import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUserId } from "@/lib/authz";
import { setActivePodcast } from "@/lib/podcastScope";

const bodySchema = z.object({ podcastId: z.string().min(1) });

// Change le podcast affiché dans naocast (sélecteur en haut de la barre latérale).
export async function POST(req: Request) {
  const userId = await requireUserId();
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const ok = await setActivePodcast(userId, parsed.data.podcastId);
  if (!ok) return NextResponse.json({ error: "Podcast introuvable." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
