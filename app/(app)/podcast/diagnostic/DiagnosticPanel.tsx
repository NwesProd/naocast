"use client";

import { useState } from "react";
import { DiagnosticFrame, type DiagnosticUser } from "@/components/diagnostic/DiagnosticFrame";

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });

// Dernier résultat (date, niveau) avec un bouton pour refaire le diagnostic ; sans résultat, le diagnostic s'ouvre direct.
export function DiagnosticPanel({ user, last }: { user: DiagnosticUser; last: { niveau: number | null; etapes: number | null; date: string } | null }) {
  const [open, setOpen] = useState(!last);
  return (
    <div className="space-y-5">
      {last && !open && (
        <section className="rounded-[20px] bg-mint p-6 text-mint-ink">
          <p className="text-sm text-mint-muted">Dernier diagnostic, le {dateFmt.format(new Date(last.date))}</p>
          <p className="mt-1 font-display text-3xl font-bold">{last.niveau ? `Niveau ${last.niveau}` : "Résultat enregistré"}</p>
          {last.etapes != null && (
            <p className="mt-1 text-sm">
              {last.etapes} étape{last.etapes > 1 ? "s" : ""} peu{last.etapes > 1 ? "vent" : "t"} monter d&apos;un niveau.
            </p>
          )}
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-4 rounded-[10px] bg-primary-button px-[22px] py-3 text-[19px] font-bold text-white transition hover:brightness-110"
          >
            Refaire le diagnostic
          </button>
        </section>
      )}
      {open && <DiagnosticFrame context="app" user={user} signupUrl={null} />}
    </div>
  );
}
