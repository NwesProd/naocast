import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createWriteStream } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { pipeline } from "stream/promises";
import { tmpdir } from "os";
import path from "path";
import { z } from "zod";
import { guardStorage } from "@/lib/storageQuota";
import { parseMultipart } from "@/lib/parseMultipart";
import {
  storageMode,
  createDirectUpload,
  getDirectUploadPartUrl,
  completeDirectUpload,
  abortDirectUpload,
  listAllObjects,
  putLocalFile,
} from "@/lib/storage";
import { isVideoFile, registerDelivery, resolveEditorLink } from "@/lib/editorLink";

// Dépôt du montage par le monteur, via le lien privé reçu par email (aucun compte naocast). Même envoi direct par blocs
// que la vidéo finale (cf. episodes/[id]/final) ; en stockage local (dev), repli sur un envoi multipart via le serveur.
// Le dépôt n'est ouvert qu'à la première version, puis après un renvoi de commentaires par le podcasteur.
const PART_SIZE = 32 * 1024 * 1024;

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("init"), filename: z.string().min(1).max(300), contentType: z.string().max(200).optional(), size: z.number().int().min(0).optional() }),
  z.object({ action: z.literal("part-url"), key: z.string(), uploadId: z.string(), partNumber: z.number().int().min(1).max(10000) }),
  z.object({
    action: z.literal("complete"),
    key: z.string(),
    uploadId: z.string(),
    parts: z.array(z.object({ partNumber: z.number().int().min(1), etag: z.string().min(1) })).min(1),
    filename: z.string().max(300).optional(),
    note: z.string().max(5000).optional(),
  }),
  z.object({ action: z.literal("abort"), key: z.string(), uploadId: z.string() }),
]);

const REFUSED = "Dépôt impossible pour le moment : le podcasteur doit d'abord te renvoyer des commentaires, ou le montage est déjà validé.";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const resolved = await resolveEditorLink(token);
  if (!resolved.ok) return NextResponse.json({ error: "Ce lien n'est plus valable." }, { status: 404 });
  if (!resolved.canDeposit) return NextResponse.json({ error: REFUSED }, { status: 409 });
  const { episode, link } = resolved;
  const prefix = `episodes/${episode.id}/final/`;

  // Repli sans envoi direct : multipart classique via le serveur (stockage local).
  if ((req.headers.get("content-type") || "").startsWith("multipart/")) {
    const blocked = await guardStorage(episode.ownerId, { req });
    if (blocked) return blocked;
    const tmpDir = await mkdtemp(path.join(tmpdir(), "naocast-depot-"));
    try {
      let key: string | null = null;
      let filename = "";
      let rejected = false;
      const fields = await parseMultipart(req, async (file) => {
        if (file.fieldName !== "file" || !file.filename || key) {
          file.stream.resume();
          return;
        }
        if (!isVideoFile(file.filename, file.mimeType)) {
          rejected = true;
          file.stream.resume();
          return;
        }
        const tmpPath = path.join(tmpDir, "upload");
        await pipeline(file.stream, createWriteStream(tmpPath));
        filename = file.filename;
        key = `${prefix}${randomUUID()}-${file.filename.replace(/[\\/]/g, "_")}`;
        await putLocalFile(key, tmpPath, file.mimeType);
      });
      if (rejected) return NextResponse.json({ error: "Dépose un fichier vidéo (MP4, MOV...)." }, { status: 400 });
      if (!key) return NextResponse.json({ error: "Fichier manquant." }, { status: 400 });
      const done = await registerDelivery({ link, episode, storageKey: key, filename, note: fields.note });
      if ("conflict" in done) return NextResponse.json({ error: REFUSED }, { status: 409 });
      return NextResponse.json({ ok: true, number: done.number });
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const body = parsed.data;

  if (storageMode !== "s3") return NextResponse.json({ direct: false });

  if (body.action === "init") {
    if (!isVideoFile(body.filename, body.contentType)) return NextResponse.json({ error: "Dépose un fichier vidéo (MP4, MOV...)." }, { status: 400 });
    const blocked = await guardStorage(episode.ownerId, { bytes: body.size });
    if (blocked) return blocked;
    const key = `${prefix}${randomUUID()}-${body.filename.replace(/[\\/]/g, "_")}`;
    const uploadId = await createDirectUpload(key, body.contentType);
    return NextResponse.json({ direct: true, key, uploadId, partSize: PART_SIZE });
  }

  if (!body.key.startsWith(prefix)) return NextResponse.json({ error: "Clé de fichier invalide." }, { status: 400 });
  if (body.action === "part-url") {
    return NextResponse.json({ url: await getDirectUploadPartUrl(body.key, body.uploadId, body.partNumber) });
  }
  if (body.action === "abort") {
    await abortDirectUpload(body.key, body.uploadId);
    return NextResponse.json({ ok: true });
  }

  try {
    await completeDirectUpload(body.key, body.uploadId, body.parts);
  } catch (err) {
    await abortDirectUpload(body.key, body.uploadId).catch(() => {});
    console.error("[depot] finalisation impossible:", (err as Error).message);
    return NextResponse.json({ error: "Le fichier n'a pas pu être finalisé, réessaie." }, { status: 502 });
  }
  if (!(await listAllObjects(body.key)).some((o) => o.key === body.key)) {
    return NextResponse.json({ error: "Fichier introuvable après l'envoi, réessaie." }, { status: 502 });
  }
  const done = await registerDelivery({ link, episode, storageKey: body.key, filename: body.filename || path.basename(body.key), note: body.note });
  if ("conflict" in done) return NextResponse.json({ error: REFUSED }, { status: 409 });
  return NextResponse.json({ ok: true, number: done.number });
}
