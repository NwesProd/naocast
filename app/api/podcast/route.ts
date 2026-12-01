import { activePodcastWhere } from "@/lib/podcastScope";
import { guardStorage } from "@/lib/storageQuota";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { putObject, putLocalFile, deleteObject } from "@/lib/storage";
import { deleteEpisodeStorage, deletePodcastFiles } from "@/lib/pipeline/cleanup";
import { parseMultipart } from "@/lib/parseMultipart";
import { requireUserId, AuthError } from "@/lib/authz";
import { transcodeForWebPreview } from "@/lib/pipeline/ffmpeg";
import { optimizeCover } from "@/lib/image";
import { randomUUID } from "crypto";
import { mkdtemp, rm } from "fs/promises";
import { createWriteStream } from "fs";
import { pipeline } from "stream/promises";
import { tmpdir } from "os";
import path from "path";

// Configuration du podcast (une fois, à la création), un seul podcast par
// compte au MVP. Titre, pochette, générique de début/fin, jingle, logo permanent
// (incrusté à chaque rendu, cf. lib/pipeline/render.ts).
export async function GET() {
  const userId = await requireUserId();
  const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(userId) });
  return NextResponse.json(podcast);
}

const PREFIX_BY_FIELD: Record<string, string> = {
  cover: "podcast/cover",
  intro: "podcast/intro",
  outro: "podcast/outro",
  logo: "podcast/logo",
  jingle: "podcast/jingle",
};

// Champs pour lesquels on génère aussi un aperçu web-compatible (H.264/AAC) :
// le fichier original du générique peut être dans un codec/conteneur que les
// navigateurs ne savent pas décoder (HEVC, ProRes...), contrairement à ffmpeg.
const TRANSCODE_PREVIEW_FIELDS = new Set(["intro", "outro"]);

export async function POST(req: Request) {
  let userId: string;
  try {
    userId = await requireUserId();
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: "Votre session a expiré, reconnectez-vous." }, { status: 401 });
    }
    throw err;
  }

  const blocked = await guardStorage(userId, { req });
  if (blocked) return blocked;

  const tmpDir = await mkdtemp(path.join(tmpdir(), "podtool-podcast-"));

  try {
    const keys: Record<string, string> = {};
    const previewKeys: Record<string, string> = {};

    const fields = await parseMultipart(req, async (file) => {
      if (!file.filename) {
        // Champ file vide (aucun fichier sélectionné) : un <input type="file">
        // sans fichier est quand même envoyé comme une part multipart par le
        // navigateur (via `new FormData(form)`). Il faut vider son flux, sinon
        // busboy reste bloqué en attente de sa lecture et le parsing entier
        // du formulaire ne se termine jamais.
        file.stream.resume();
        return;
      }
      const prefix = PREFIX_BY_FIELD[file.fieldName];
      if (!prefix) {
        file.stream.resume();
        return;
      }

      const key = `${prefix}/${randomUUID()}-${file.filename}`;

      if (!TRANSCODE_PREVIEW_FIELDS.has(file.fieldName)) {
        // Pochette/logo : petites images, bufferisées en mémoire pour
        // l'upload. Un flux busboy n'expose jamais sa longueur à l'avance,
        // or R2 refuse l'upload "chunked" sans longueur connue.
        const chunks: Buffer[] = [];
        for await (const chunk of file.stream) chunks.push(chunk as Buffer);
        if (file.fieldName === "cover") {
          // Pochette : ramenée à environ 1 Mo si elle est plus lourde (cf. lib/image.ts).
          const img = await optimizeCover(Buffer.concat(chunks), file.mimeType);
          const coverKey = `${prefix}/${randomUUID()}-${file.filename.replace(/\.[^.]+$/, "")}.${img.ext}`;
          await putObject(coverKey, img.buffer, img.mimeType);
          keys[file.fieldName] = coverKey;
          return;
        }
        await putObject(key, Buffer.concat(chunks), file.mimeType);
        keys[file.fieldName] = key;
        return;
      }

      // Générique : on passe par un fichier temporaire (nécessaire à ffmpeg),
      // on stocke l'original tel quel, puis on tente un transcodage d'aperçu.
      const tmpPath = path.join(tmpDir, `${file.fieldName}-${file.filename}`);
      await pipeline(file.stream, createWriteStream(tmpPath));
      await putLocalFile(key, tmpPath, file.mimeType);
      keys[file.fieldName] = key;

      try {
        const previewPath = path.join(tmpDir, `${file.fieldName}-preview.mp4`);
        await transcodeForWebPreview(tmpPath, previewPath);
        const previewKey = `${prefix}/${randomUUID()}-preview.mp4`;
        await putLocalFile(previewKey, previewPath, "video/mp4");
        previewKeys[file.fieldName] = previewKey;
      } catch (err) {
        // Best-effort : sans ffmpeg installé (ou en cas d'échec de
        // transcodage), l'original reste utilisable par le pipeline de
        // rendu, seul l'aperçu navigateur ne sera pas disponible.
        console.warn(`[podcast] transcodage d'aperçu indisponible pour ${file.fieldName}:`, (err as Error).message);
      }
    });

    // Le titre vit désormais dans l'onglet "ADN" (cf. POST /api/podcast/dna),
    // pas dans ce formulaire "Bibliothèque de médias", requis seulement à la toute
    // première configuration (pas encore de podcast, donc pas encore de
    // titre choisi ailleurs).
    const title = (fields.title || "").trim();
    const existingPodcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(userId) });
    if (!existingPodcast && !title) {
      return NextResponse.json({ error: "Configurez d'abord le titre du podcast dans l'onglet ADN." }, { status: 400 });
    }

    const data: {
      title?: string;
      coverKey?: string;
      introKey?: string;
      outroKey?: string;
      logoKey?: string;
      jingleKey?: string;
      introPreviewKey?: string | null;
      outroPreviewKey?: string | null;
    } = {};

    if (title) data.title = title;
    if (keys.cover) data.coverKey = keys.cover;
    if (keys.intro) data.introKey = keys.intro;
    if (keys.outro) data.outroKey = keys.outro;
    if (keys.logo) data.logoKey = keys.logo;
    if (keys.jingle) data.jingleKey = keys.jingle;
    if (previewKeys.intro) data.introPreviewKey = previewKeys.intro;
    if (previewKeys.outro) data.outroPreviewKey = previewKeys.outro;
    // Nouveau générique sans aperçu (transcodage indisponible) : l'ancien
    // aperçu montrerait l'ancien générique, on le retire plutôt que de le garder.
    if (keys.intro && !previewKeys.intro) data.introPreviewKey = null;
    if (keys.outro && !previewKeys.outro) data.outroPreviewKey = null;

    const podcast = existingPodcast
      ? await prisma.podcast.update({ where: { id: existingPodcast.id }, data })
      : await prisma.podcast.create({ data: { userId, title, ...data } });

    // Les fichiers remplacés (ancienne pochette, ancien logo, anciens
    // génériques et leurs aperçus) ne servent plus à rien : on les supprime du
    // stockage plutôt que de les y laisser, facturés, indéfiniment.
    if (existingPodcast) {
      const replaced = (["coverKey", "logoKey", "jingleKey", "introKey", "outroKey", "introPreviewKey", "outroPreviewKey"] as const)
        .filter((field) => field in data && existingPodcast[field] && existingPodcast[field] !== data[field])
        .map((field) => existingPodcast[field]!);
      await Promise.all(replaced.map((key) => deleteObject(key).catch(() => {})));
    }

    return NextResponse.json(podcast);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

// Suppression définitive du podcast (ADN, bible, graphisme) : la cascade
// Prisma efface aussi ses épisodes, mais jamais les fichiers stockés (R2/B2)
// qu'ils référencent, supprimés ici d'abord pour ne rien laisser d'orphelin.
export async function DELETE() {
  const userId = await requireUserId();
  const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(userId), include: { episodes: { select: { id: true } }, mediaAssets: { select: { key: true } } } });
  if (podcast) {
    for (const episode of podcast.episodes) await deleteEpisodeStorage(episode.id);
    await deletePodcastFiles(podcast);
  }
  await prisma.podcast.deleteMany({ where: { userId } });
  return NextResponse.json({ ok: true });
}
