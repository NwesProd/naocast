import { activePodcastWhere } from "@/lib/podcastScope";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { Prisma } from "@/app/generated/prisma/client";
import { putObject } from "@/lib/storage";
import { parseMultipart } from "@/lib/parseMultipart";
import { requireUserId, AuthError } from "@/lib/authz";
import { jsonResponse } from "@/lib/json";
import { randomUUID } from "crypto";

interface ReferenceFile {
  key: string;
  filename: string;
  mimeType: string;
}

// Onglet "ADN" (Mon podcast) : titre + positionnement en texte libre (les
// documents de la bible passent par POST /api/podcast/bible/files). Route
// distincte de POST /api/podcast (onglet "Bibliothèque de médias") : les deux onglets
// s'enregistrent indépendamment plutôt que de partager un seul gros formulaire.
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

  const existing = await prisma.podcast.findFirst({ where: await activePodcastWhere(userId) });
  const newFiles: ReferenceFile[] = [];

  const fields = await parseMultipart(req, async (file) => {
    if (!file.filename) {
      file.stream.resume();
      return;
    }
    if (file.fieldName !== "referenceFiles") {
      file.stream.resume();
      return;
    }
    // Documents de référence (bible existante, notes...) : de petits fichiers
    // (.pdf/.txt/.md), bufferisés en mémoire pour l'upload plutôt qu'en
    // streaming, un flux busboy n'expose jamais sa longueur à l'avance, or
    // R2 refuse l'upload "chunked" sans longueur connue (contrairement à un
    // Buffer, dont la taille est explicite).
    const chunks: Buffer[] = [];
    for await (const chunk of file.stream) chunks.push(chunk as Buffer);
    const key = `podcast/reference/${randomUUID()}-${file.filename}`;
    await putObject(key, Buffer.concat(chunks), file.mimeType);
    newFiles.push({ key, filename: file.filename, mimeType: file.mimeType });
  });

  const title = (fields.title || "").trim();
  if (!title) return NextResponse.json({ error: "Le titre est requis." }, { status: 400 });

  const existingFiles = (existing?.referenceFiles as ReferenceFile[] | null) ?? [];
  const referenceFiles = [...existingFiles, ...newFiles];

  const podcast = existing
    ? await prisma.podcast.update({
        where: { id: existing.id },
        data: {
          title,
          dna: fields.dna !== undefined ? fields.dna || null : undefined,
          referenceFiles: referenceFiles as unknown as Prisma.InputJsonValue,
        },
      })
    : await prisma.podcast.create({
        data: {
          userId,
          title,
          dna: fields.dna || null,
          referenceFiles: referenceFiles as unknown as Prisma.InputJsonValue,
        },
      });

  return jsonResponse(podcast);
}
