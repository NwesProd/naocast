import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { WORKFLOW_KIND } from "@/lib/diagnostic";
import { DiagnosticPanel } from "./DiagnosticPanel";
import type { DiagnosticRestore } from "@/components/diagnostic/DiagnosticFrame";

// Libellé enregistré dans le résultat -> code de réponse du diagnostic (T toi, C Claude, D délégation, N pas fait).
const CODE_BY_LABEL: Record<string, string> = { "moi-même": "T", "Claude ou une autre IA": "C", "je délègue": "D", "je ne le fais pas": "N" };

function restoreFrom(data: unknown, prenom: string, email: string): DiagnosticRestore | null {
  const reponses = (data as { reponses?: Record<string, { reponse?: string }> } | null)?.reponses;
  if (!reponses) return null;
  const ans: Record<string, string> = {};
  for (const [id, r] of Object.entries(reponses)) {
    const code = r?.reponse ? CODE_BY_LABEL[r.reponse] : undefined;
    if (code) ans[id] = code;
  }
  if (Object.keys(ans).length === 0) return null;
  return { state: { fn: prenom, em: email, i: 0, ans, view: "res" }, data };
}

export const metadata = { title: "Mon workflow | naocast." };

// Diagnostic du workflow post-prod, dans l'app : le prénom et l'e-mail viennent du compte, le résultat est enregistré
// sur le compte avec son historique.
export default async function AppDiagnosticPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { email: true, firstName: true } });
  const last = await prisma.diagnosticSubmission.findFirst({
    where: { userId: session.user.id, kind: WORKFLOW_KIND, step: "result" },
    orderBy: { createdAt: "desc" },
    select: { niveau: true, etapesAProgresser: true, createdAt: true, data: true },
  });
  return (
    <main className="w-full p-8">
      <h1 className="mb-1 text-2xl font-bold">Mon workflow</h1>
      <p className="mb-6 text-sm text-text-muted">Améliore ton workflow de post-production</p>
      <DiagnosticPanel
        user={{ prenom: user.firstName ?? "", email: user.email }}
        last={last ? { niveau: last.niveau, etapes: last.etapesAProgresser, date: last.createdAt.toISOString() } : null}
        restore={last ? restoreFrom(last.data, user.firstName ?? "", user.email) : null}
      />
    </main>
  );
}
