import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { WORKFLOW_KIND } from "@/lib/diagnostic";
import { DiagnosticPanel } from "./DiagnosticPanel";

export const metadata = { title: "Mon diagnostic | naocast." };

// Diagnostic du workflow post-prod, dans l'app : le prénom et l'e-mail viennent du compte, le résultat est enregistré
// sur le compte avec son historique.
export default async function AppDiagnosticPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const user = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { email: true, firstName: true } });
  const last = await prisma.diagnosticSubmission.findFirst({
    where: { userId: session.user.id, kind: WORKFLOW_KIND, step: "result" },
    orderBy: { createdAt: "desc" },
    select: { niveau: true, etapesAProgresser: true, createdAt: true },
  });
  return (
    <main className="w-full p-8">
      <h1 className="mb-1 text-2xl font-bold">Mon diagnostic</h1>
      <p className="mb-6 text-sm text-text-muted">Où en est ton workflow de post-production, et quelles étapes peux-tu confier à Claude.</p>
      <DiagnosticPanel
        user={{ prenom: user.firstName ?? "", email: user.email }}
        last={last ? { niveau: last.niveau, etapes: last.etapesAProgresser, date: last.createdAt.toISOString() } : null}
      />
    </main>
  );
}
