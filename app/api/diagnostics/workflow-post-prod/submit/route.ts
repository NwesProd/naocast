import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { clientIp, rateLimited } from "@/lib/rateLimit";
import { MAX_DATA_BYTES, WORKFLOW_KIND, WORKFLOW_SOURCE, newToken, resultFields } from "@/lib/diagnostic";
import type { Prisma } from "@/app/generated/prisma/client";

const schema = z.object({
  contact: z.object({ prenom: z.string().trim().max(80).optional(), email: z.string().trim().max(200).optional() }).optional(),
  step: z.enum(["start", "result"]),
  data: z.record(z.string(), z.unknown()).optional(),
  submissionId: z.string().min(8).max(64).optional(),
});

// Enregistre une passe du diagnostic. Public (sans compte) : crée ou met à jour un lead et sa soumission (« start » puis
// « result » mettent à jour la même soumission). Connecté : la soumission est rattachée au compte, avec historique.
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_DATA_BYTES + 4096) return NextResponse.json({ error: "Données trop volumineuses." }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const { contact, step, data, submissionId } = parsed.data;
  if (data && JSON.stringify(data).length > MAX_DATA_BYTES) return NextResponse.json({ error: "Données trop volumineuses." }, { status: 413 });

  const session = await auth();
  const fields = step === "result" ? resultFields(data) : { niveau: null, moyenne: null, etapesAProgresser: null };
  const dataJson = (data ?? undefined) as Prisma.InputJsonValue | undefined;

  // Compte connecté : rattaché à l'utilisateur, jamais de lead. Chaque résultat est une nouvelle ligne d'historique.
  if (session?.user) {
    if (step === "start") return NextResponse.json({ submissionId: null });
    const recent = await prisma.diagnosticSubmission.findFirst({
      where: { userId: session.user.id, kind: WORKFLOW_KIND, createdAt: { gt: new Date(Date.now() - 60_000) } },
      orderBy: { createdAt: "desc" },
    });
    if (recent && recent.moyenne === fields.moyenne && recent.etapesAProgresser === fields.etapesAProgresser) {
      await prisma.diagnosticSubmission.update({ where: { id: recent.id }, data: { data: dataJson } });
      return NextResponse.json({ submissionId: recent.token });
    }
    const created = await prisma.diagnosticSubmission.create({
      data: { token: newToken(), kind: WORKFLOW_KIND, userId: session.user.id, step, data: dataJson, ...fields },
    });
    return NextResponse.json({ submissionId: created.token });
  }

  // Public.
  if (rateLimited(`diag:${clientIp(req)}`, 120, 10 * 60_000)) return NextResponse.json({ error: "Trop de requêtes, réessaie dans quelques minutes." }, { status: 429 });
  const email = (contact?.email ?? "").toLowerCase();
  const prenom = contact?.prenom ?? "";
  if (!prenom || !z.string().email().safeParse(email).success) return NextResponse.json({ error: "Prénom ou e-mail invalide." }, { status: 400 });

  const lead = await prisma.lead.upsert({
    where: { email },
    create: { email, firstName: prenom, source: WORKFLOW_SOURCE },
    update: { firstName: prenom },
  });

  const existing = submissionId
    ? await prisma.diagnosticSubmission.findFirst({ where: { token: submissionId, kind: WORKFLOW_KIND, leadId: lead.id, userId: null } })
    : null;
  if (existing) {
    // Un « start » tardif ne doit pas écraser un résultat déjà enregistré.
    if (step === "start" && existing.step === "result") return NextResponse.json({ submissionId: existing.token });
    await prisma.diagnosticSubmission.update({ where: { id: existing.id }, data: { step, data: dataJson, ...fields } });
    return NextResponse.json({ submissionId: existing.token });
  }
  const created = await prisma.diagnosticSubmission.create({
    data: { token: newToken(), kind: WORKFLOW_KIND, leadId: lead.id, step, data: dataJson, ...fields },
  });
  return NextResponse.json({ submissionId: created.token });
}
