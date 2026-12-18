"use client";

import { useState } from "react";
import { DiagnosticFrame, type DiagnosticRestore, type DiagnosticUser } from "@/components/diagnostic/DiagnosticFrame";

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

// Dernier résultat : un clic rouvre son détail (où l'on peut corriger les réponses une à une), un bouton refait tout le
// diagnostic. Sans résultat, le diagnostic s'ouvre directement.
export function DiagnosticPanel({
  user,
  last,
  restore,
}: {
  user: DiagnosticUser;
  last: { niveau: number | null; etapes: number | null; date: string } | null;
  restore: DiagnosticRestore | null;
}) {
  const [mode, setMode] = useState<"card" | "detail" | "redo">(!last ? "redo" : "card");
  const canDetail = !!restore;
  return (
    <div className="space-y-5">
      {last && mode === "card" && (
        <section
          role={canDetail ? "button" : undefined}
          tabIndex={canDetail ? 0 : undefined}
          onClick={canDetail ? () => setMode("detail") : undefined}
          onKeyDown={canDetail ? (e) => (e.key === "Enter" || e.key === " ") && setMode("detail") : undefined}
          className={`rounded-[20px] bg-mint p-6 text-mint-ink ${canDetail ? "cursor-pointer transition hover:brightness-[0.98]" : ""}`}
        >
          <p className="text-sm text-mint-muted">Dernier diagnostic, le {dateFmt.format(new Date(last.date))}</p>
          <p className="mt-1 font-display text-3xl font-bold">{last.niveau ? `Niveau ${last.niveau}` : "Résultat enregistré"}</p>
          {last.etapes != null && (
            <p className="mt-1 text-sm">
              {last.etapes} étape{last.etapes > 1 ? "s" : ""} peu{last.etapes > 1 ? "vent" : "t"} monter d&apos;un niveau.
            </p>
          )}
          {canDetail && <p className="mt-2 text-sm font-semibold underline">Voir le détail et corriger mes réponses</p>}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMode("redo");
            }}
            className="mt-4 rounded-[10px] bg-primary-button px-[22px] py-3 text-[19px] font-bold text-white transition hover:brightness-110"
          >
            Refaire le diagnostic
          </button>
        </section>
      )}
      {mode !== "card" && last && (
        <button type="button" onClick={() => setMode("card")} className="text-sm font-semibold text-text-muted underline hover:text-ink">
          Retour à mon dernier résultat
        </button>
      )}
      {mode === "detail" && <DiagnosticFrame key="detail" context="app" user={user} signupUrl={null} restore={restore} />}
      {mode === "redo" && <DiagnosticFrame key="redo" context="app" user={user} signupUrl={null} />}
    </div>
  );
}
