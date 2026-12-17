import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUserId, requireOwnedEpisode } from "@/lib/authz";

// Commentaire du podcasteur, à un instant de la dernière version déposée par le monteur (« Mon monteur »).
const bodySchema = z.object({ atMs: z.number().int().min(0).max(24 * 3600 * 1000), text: z.string().trim().min(1).max(2000) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: episodeId } = await params;
  let episode;
  try {
    const userId = await requireUserId();
    episode = await requireOwnedEpisode(userId, episodeId);
  } catch {
    return NextResponse.json({ error: "Épisode introuvable." }, { status: 404 });
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Commentaire invalide." }, { status: 400 });
  if (episode.status === "EXPORTED") return NextResponse.json({ error: "Le montage est validé." }, { status: 409 });

  const latest = await prisma.editorDelivery.findFirst({ where: { episodeId }, orderBy: { number: "desc" } });
  if (!latest || latest.status !== "PENDING_REVIEW") return NextResponse.json({ error: "Aucune version à commenter." }, { status: 409 });
  const comment = await prisma.reviewComment.create({ data: { deliveryId: latest.id, atMs: parsed.data.atMs, text: parsed.data.text } });
  return NextResponse.json({ id: comment.id });
}
