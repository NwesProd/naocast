import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";

// Diagnostic « workflow post-prod » : un HTML autonome (public/diagnostics/) servi dans une iframe isolée, branché sur
// naocast par un pont (cf. app/api/embed/workflow). Ce fichier gère l'enregistrement des soumissions.
export const WORKFLOW_KIND = "workflow-post-prod";
export const WORKFLOW_SOURCE = "Diagnostic workflow post-prod";
export const MAX_DATA_BYTES = 100 * 1024;

export const newToken = () => randomBytes(18).toString("base64url");

// Colonnes déduites du résultat (le JSON complet est conservé tel quel dans `data`).
export function resultFields(data: unknown): { niveau: number | null; moyenne: number | null; etapesAProgresser: number | null } {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
  const moyenne = typeof d.moyenne === "number" && Number.isFinite(d.moyenne) && d.moyenne >= 0 && d.moyenne <= 3 ? d.moyenne : null;
  return { niveau: int(d.niveau, 1, 3), moyenne, etapesAProgresser: int(d.etapes_a_progresser, 0, 50) };
}

// Rattache une soumission publique au compte qui vient d'être créé (jeton reçu dans l'URL d'inscription).
export async function claimSubmission(token: string, userId: string): Promise<void> {
  const sub = await prisma.diagnosticSubmission.findUnique({ where: { token }, include: { lead: true } });
  if (!sub || sub.userId) return;
  await prisma.diagnosticSubmission.update({ where: { id: sub.id }, data: { userId } });
  if (sub.lead?.firstName) await prisma.user.updateMany({ where: { id: userId, firstName: null }, data: { firstName: sub.lead.firstName } });
}
