import { withAdmin } from "@/lib/adminApi";
import { prisma } from "@/lib/db";
import { progressLabel } from "@/lib/diagnostic";

// Export CSV des soumissions du diagnostic (séparateur « ; » et BOM pour s'ouvrir correctement dans Excel).
const cell = (v: unknown) => {
  let t = v == null ? "" : String(v);
  // Neutralise les formules de tableur (=, +, -, @) dans les champs saisis par les visiteurs.
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
};

export const GET = withAdmin(async () => {
  const subs = await prisma.diagnosticSubmission.findMany({
    orderBy: { createdAt: "desc" },
    include: { lead: { select: { firstName: true, email: true } }, user: { select: { email: true, firstName: true } } },
  });
  const head = ["date", "prenom", "email", "origine", "etat", "avancement", "niveau", "moyenne", "etapes_a_progresser", "detail_json"];
  const rows = subs.map((s) =>
    [
      s.createdAt.toISOString(),
      s.user?.firstName ?? s.lead?.firstName ?? "",
      s.user?.email ?? s.lead?.email ?? "",
      s.userId ? "app" : "public",
      s.step,
      progressLabel(s.step, s.data),
      s.niveau,
      s.moyenne,
      s.etapesAProgresser,
      s.data ? JSON.stringify(s.data) : "",
    ].map(cell).join(";")
  );
  return new Response("﻿" + [head.map(cell).join(";"), ...rows].join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="diagnostics.csv"' },
  });
});
