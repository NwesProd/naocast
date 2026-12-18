"use client";

import { useState } from "react";
import { DiagnosticFrame, type DiagnosticRestore, type DiagnosticUser } from "@/components/diagnostic/DiagnosticFrame";

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

// Le dernier résultat s'ouvre directement en détail complet (où l'on peut corriger les réponses une à une), avec un
// bouton pour refaire tout le diagnostic. Sans résultat exploitable, le diagnostic s'ouvre directement.
export function DiagnosticPanel({
  user,
  last,
  restore,
}: {
  user: DiagnosticUser;
  last: { niveau: number | null; etapes: number | null; date: string } | null;
  restore: DiagnosticRestore | null;
}) {
  const [mode, setMode] = useState<"detail" | "redo">(last && restore ? "detail" : "redo");
  return (
    <div className="space-y-5">
      {last && restore && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-muted">
            {mode === "detail" ? `Dernier diagnostic, le ${dateFmt.format(new Date(last.date))}` : "Nouveau diagnostic"}
          </p>
          {mode === "detail" ? (
            <button
              type="button"
              onClick={() => setMode("redo")}
              className="rounded-[10px] bg-primary-button px-[22px] py-3 text-[19px] font-bold text-white transition hover:brightness-110"
            >
              Refaire le diagnostic
            </button>
          ) : (
            <button type="button" onClick={() => setMode("detail")} className="text-sm font-semibold text-text-muted underline hover:text-ink">
              Retour à mon dernier résultat
            </button>
          )}
        </div>
      )}
      {mode === "detail" && <DiagnosticFrame key="detail" context="app" user={user} signupUrl={null} restore={restore} />}
      {mode === "redo" && <DiagnosticFrame key="redo" context="app" user={user} signupUrl={null} />}
    </div>
  );
}
