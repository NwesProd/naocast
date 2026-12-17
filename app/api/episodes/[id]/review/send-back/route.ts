import { NextResponse } from "next/server";
import { requireUserId, requireOwnedEpisode } from "@/lib/authz";
import { sendBackToEditor } from "@/lib/editorLink";

// Renvoie au monteur les commentaires de la dernière version : il peut alors déposer une nouvelle version.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: episodeId } = await params;
  try {
    const userId = await requireUserId();
    await requireOwnedEpisode(userId, episodeId);
  } catch {
    return NextResponse.json({ error: "Épisode introuvable." }, { status: 404 });
  }
  const result = await sendBackToEditor(episodeId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
