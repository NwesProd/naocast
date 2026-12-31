import { requireAdminPage } from "@/lib/admin";
import { prisma } from "@/lib/db";
import { progressLabel } from "@/lib/diagnostic";
import { Pill, formatDateTime } from "../ui";

// Soumissions du diagnostic « workflow post-prod » : public (lead magnet) ou depuis l'app, la plus récente d'abord.
export default async function AdminDiagnosticsPage() {
  await requireAdminPage();
  const subs = await prisma.diagnosticSubmission.findMany({
    orderBy: { createdAt: "desc" },
    take: 500,
    include: { lead: { select: { firstName: true, email: true } }, user: { select: { email: true, firstName: true } } },
  });

  return (
    <>
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">diagnostics</h1>
          <p className="admin-subtitle">{subs.length} soumission{subs.length > 1 ? "s" : ""} du diagnostic workflow post-prod.</p>
        </div>
        <a href="/api/admin/diagnostics/export" className="admin-btn secondary">
          Exporter en CSV
        </a>
      </div>

      {subs.length === 0 ? (
        <div className="admin-card admin-empty">
          <p style={{ margin: 0 }}>Aucune soumission pour l&apos;instant.</p>
        </div>
      ) : (
        <div className="admin-card" style={{ overflowX: "auto" }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Prénom</th>
                <th>E-mail</th>
                <th>Origine</th>
                <th>Niveau</th>
                <th>Étapes à progresser</th>
                <th>Avancement</th>
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => {
                const email = s.user?.email ?? s.lead?.email ?? "";
                const prenom = s.user?.firstName ?? s.lead?.firstName ?? "";
                return (
                  <tr key={s.id}>
                    <td>{formatDateTime(s.createdAt)}</td>
                    <td>{prenom}</td>
                    <td>{email}</td>
                    <td>
                      <Pill tone={s.userId ? "success" : "blue"}>{s.userId ? "app" : "public"}</Pill>
                    </td>
                    <td>{s.niveau ?? "-"}</td>
                    <td>{s.etapesAProgresser ?? "-"}</td>
                    <td>
                      <details>
                        <summary>{progressLabel(s.step, s.data)}</summary>
                        <pre style={{ maxWidth: 520, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap" }}>{JSON.stringify(s.data, null, 2)}</pre>
                      </details>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
