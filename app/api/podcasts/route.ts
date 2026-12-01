import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/authz";
import { getUserPlan } from "@/lib/entitlements";
import { PLAN_MULTI_PODCAST } from "@/lib/plan";
import { setActivePodcast } from "@/lib/podcastScope";

const bodySchema = z.object({ title: z.string().trim().min(1, "Donne un nom à ton podcast.").max(120) });

// Crée un nouveau podcast et en fait le podcast actif. Le premier podcast d'un compte est toujours possible ;
// les suivants demandent un forfait avec multi-podcast (infinity, lifetime).
export async function POST(req: Request) {
  const userId = await requireUserId();
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Requête invalide." }, { status: 400 });

  const existing = await prisma.podcast.count({ where: { userId } });
  if (existing > 0) {
    const plan = await getUserPlan(userId);
    if (!PLAN_MULTI_PODCAST[plan]) {
      return NextResponse.json({ error: "Plusieurs podcasts, c'est avec naocast infinity. Passe à infinity pour en créer un nouveau." }, { status: 403 });
    }
  }

  const podcast = await prisma.podcast.create({ data: { userId, title: parsed.data.title } });
  await setActivePodcast(userId, podcast.id);
  return NextResponse.json({ id: podcast.id, title: podcast.title });
}
