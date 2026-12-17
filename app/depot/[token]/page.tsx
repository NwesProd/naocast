import type { Metadata } from "next";
import { resolveEditorLink, EDITOR_LINK_DAYS } from "@/lib/editorLink";
import { timecode } from "@/lib/timecode";
import { DepositClient } from "./DepositClient";

// Page publique du monteur (lien privé reçu par email, sans compte naocast) : il y dépose le montage, lit les commentaires
// du podcasteur et dépose une nouvelle version quand le podcasteur lui en renvoie. Le jeton fait office de clé : la page
// ne s'indexe pas et ne transmet pas son adresse aux sites externes.
export const metadata: Metadata = { title: "Déposer le montage | naocast.", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-[#FAF8F5] px-4 py-10">
      <div className="mx-auto w-full max-w-xl space-y-5">
        <p className="text-lg font-bold text-ink">naocast.</p>
        {children}
      </div>
    </main>
  );
}

export default async function DepositPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await resolveEditorLink(token);

  if (!r.ok) {
    return (
      <Shell>
        <div className="rounded-xl border border-border bg-white p-6">
          <h1 className="text-lg font-bold text-ink">Ce lien n&apos;est plus valable</h1>
          <p className="mt-2 text-sm text-text-muted">
            {r.reason === "expired"
              ? `Il a expiré (un lien est valable ${EDITOR_LINK_DAYS} jours).`
              : r.reason === "revoked"
                ? "Le podcasteur en a envoyé un nouveau : utilise celui du dernier e-mail reçu."
                : "L'adresse est incorrecte ou incomplète."}{" "}
            Demande au podcasteur de t&apos;en renvoyer un.
          </p>
        </div>
      </Shell>
    );
  }

  const { episode, link, deliveries, latest, canDeposit } = r;
  const title = episode.title || "Sans titre";
  const validated = episode.status === "EXPORTED";
  const nextNumber = (latest?.number ?? 0) + 1;

  return (
    <Shell>
      <div>
        <p className="text-sm text-text-muted">{episode.podcastTitle}</p>
        <h1 className="text-xl font-bold text-ink">{title}</h1>
      </div>

      {link.notes && (
        <section className="rounded-xl bg-butter p-4">
          <p className="text-xs font-semibold text-butter-ink/70">Consignes du podcasteur</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-butter-ink">{link.notes}</p>
        </section>
      )}

      {validated && (
        <section className="rounded-xl bg-mint p-5">
          <p className="font-semibold text-mint-ink">Montage validé, merci !</p>
          <p className="mt-1 text-sm text-mint-muted">Le podcasteur a validé ton montage. Il n&apos;y a plus rien à déposer.</p>
        </section>
      )}

      {!validated && latest && latest.status === "CHANGES_REQUESTED" && (
        <section className="space-y-3 rounded-xl border border-border bg-white p-5">
          <h2 className="text-sm font-semibold text-ink">Commentaires sur la version {latest.number}</h2>
          <p className="text-xs text-text-muted">Chaque numéro est l&apos;instant de la vidéo concerné.</p>
          <ul className="divide-y divide-border rounded-md border border-border text-sm">
            {latest.comments.map((c) => (
              <li key={c.id} className="flex gap-3 px-3 py-2">
                <span className="w-14 shrink-0 font-bold text-primary-button tabular-nums">{timecode(c.atMs)}</span>
                <span className="whitespace-pre-wrap text-ink">{c.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!validated && latest && latest.status === "PENDING_REVIEW" && (
        <section className="rounded-xl border border-border bg-white p-5">
          <h2 className="text-sm font-semibold text-ink">Version {latest.number} reçue</h2>
          <p className="mt-1 text-sm text-text-muted">
            Déposée le {dateFmt.format(latest.createdAt)}. Le podcasteur la visionne : s&apos;il te renvoie des commentaires, tu recevras un e-mail et ce lien te permettra de déposer la version {latest.number + 1}.
          </p>
        </section>
      )}

      {canDeposit && <DepositClient token={token} versionNumber={nextNumber} />}

      {deliveries.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Versions déposées</h2>
          <ul className="space-y-2">
            {deliveries.map((d) => (
              <li key={d.id} className="rounded-xl border border-border bg-white p-3 text-sm">
                <p className="font-semibold text-ink">
                  Version {d.number} <span className="font-normal text-text-muted">· {dateFmt.format(d.createdAt)} · {d.filename}</span>
                </p>
                <p className="text-xs text-text-muted">
                  {d.status === "ACCEPTED" ? "Validée" : d.status === "CHANGES_REQUESTED" ? `${d.comments.length} commentaire${d.comments.length > 1 ? "s" : ""} renvoyé${d.comments.length > 1 ? "s" : ""}` : "En attente de relecture"}
                </p>
                {d.note && <p className="mt-1 whitespace-pre-wrap text-xs text-text-muted">Ta note : {d.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Shell>
  );
}
