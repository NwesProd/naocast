import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUserId } from "@/lib/authz";
import { deleteEpisodeRushes, deleteFinalVideo, freeUselessFiles, StorageActionError } from "@/lib/storageManage";

// Actions de la page « Gérer mon stockage ». Ce que l'on peut supprimer est toujours recalculé côté serveur.
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("free-useless") }),
  z.object({ action: z.literal("delete-rushes"), episodeId: z.string().min(1) }),
  z.object({ action: z.literal("delete-final-video"), episodeId: z.string().min(1) }),
]);

export async function POST(req: Request) {
  const userId = await requireUserId();
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const body = parsed.data;

  try {
    if (body.action === "free-useless") return NextResponse.json({ ok: true, ...(await freeUselessFiles(userId)) });
    if (body.action === "delete-rushes") await deleteEpisodeRushes(userId, body.episodeId);
    else await deleteFinalVideo(userId, body.episodeId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof StorageActionError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
