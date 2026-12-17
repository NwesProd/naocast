import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUserId, requireOwnedEpisode } from "@/lib/authz";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; commentId: string }> }) {
  const { id: episodeId, commentId } = await params;
  try {
    const userId = await requireUserId();
    await requireOwnedEpisode(userId, episodeId);
  } catch {
    return NextResponse.json({ error: "Épisode introuvable." }, { status: 404 });
  }
  const comment = await prisma.reviewComment.findFirst({ where: { id: commentId, delivery: { episodeId, status: "PENDING_REVIEW" } } });
  if (!comment) return NextResponse.json({ error: "Commentaire introuvable ou déjà renvoyé au monteur." }, { status: 404 });
  await prisma.reviewComment.delete({ where: { id: commentId } });
  return NextResponse.json({ ok: true });
}
