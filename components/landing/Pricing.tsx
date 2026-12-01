"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BASIC_FEATURES, AMANDINE_PHOTO, INFINITY_FEATURES, LIVES_URL, PRICES, TRIAL_DAYS, type Billing } from "@/lib/offers";

function Check({ className = "" }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`mt-0.5 shrink-0 ${className}`} aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

// Photo d'Amandine, avec une pastille à son initiale tant que le fichier n'est pas déposé dans public/.
function AmandinePhoto() {
  const [missing, setMissing] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // L'erreur de chargement peut arriver avant l'hydratation : on revérifie une fois la page active.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setMissing(true);
  }, []);
  if (missing) {
    return <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white font-display text-lg font-bold">A</span>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={AMANDINE_PHOTO} alt="Amandine" onError={() => setMissing(true)} className="h-11 w-11 shrink-0 rounded-full object-cover object-[60%_30%]" />;
}

// Section tarifs de la landing : bascule mensuel / annuel, naocast basic et naocast infinity, tous deux avec essai gratuit.
export function Pricing() {
  const [billing, setBilling] = useState<Billing>("month");
  const price = billing === "year" ? PRICES.basicYear : PRICES.basicMonth;
  const infinityPrice = billing === "year" ? PRICES.infinityYear : PRICES.infinityMonth;

  return (
    <div>
      <div className="mx-auto mb-10 flex w-fit rounded-pill border border-border bg-white p-1 text-sm font-semibold">
        {(["month", "year"] as const).map((b) => (
          <button key={b} type="button" onClick={() => setBilling(b)} className={`rounded-pill px-5 py-2 transition ${billing === b ? "bg-ink text-white" : "text-text-muted"}`}>
            {b === "month" ? "Mensuel" : "Annuel"}
            {b === "year" && <span className={`ml-2 rounded-pill px-2 py-0.5 text-xs ${billing === "year" ? "bg-primary-button text-white" : "bg-butter text-butter-ink"}`}>2 mois offerts</span>}
          </button>
        ))}
      </div>

      <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6 md:grid-cols-2">
        <div className="flex flex-col rounded-[24px] bg-mint p-8 text-mint-ink">
          <span className="w-fit rounded-pill bg-accent-teal px-3.5 py-1.5 text-xs font-semibold text-white">{TRIAL_DAYS} jours d&apos;essai gratuit</span>
          <h3 className="mt-4 font-display text-2xl font-bold">naocast basic</h3>
          <p className="mt-6 font-display text-5xl font-bold">{price.amount}</p>
          <p className="text-sm text-mint-muted">{price.suffix}</p>
          {billing === "year" && <p className="mt-1 text-sm font-semibold">{PRICES.basicYear.hint}</p>}
          <ul className="mt-6 flex-1 space-y-3 text-[15px]">
            {BASIC_FEATURES.map((f) => (
              <li key={f} className="flex gap-2.5">
                <Check className="text-accent-teal" />
                {f}
              </li>
            ))}
          </ul>
          <Link href={`/signup?plan=basic&billing=${billing}`} className="mt-8 block rounded-[10px] bg-primary-button px-[22px] py-3 text-center text-[19px] font-bold text-white transition hover:brightness-110">
            Essayer {TRIAL_DAYS} jours gratuitement
          </Link>
          <p className="mt-3 text-center text-xs text-mint-muted">Sans engagement - Résiliable en un clic</p>
        </div>

        <div className="flex flex-col rounded-[24px] bg-butter p-8 text-butter-ink">
          <span className="w-fit rounded-pill bg-ink px-3.5 py-1.5 text-xs font-semibold text-white">{TRIAL_DAYS} jours d&apos;essai gratuit</span>
          <h3 className="mt-4 font-display text-2xl font-bold">naocast infinity</h3>
          <p className="mt-6 font-display text-5xl font-bold">{infinityPrice.amount}</p>
          <p className="text-sm">{infinityPrice.suffix}</p>
          {billing === "year" && <p className="mt-1 text-sm font-semibold">{PRICES.infinityYear.hint}</p>}
          <ul className="mt-6 flex-1 space-y-3 text-[15px]">
            {INFINITY_FEATURES.map((f, i) =>
              i === INFINITY_FEATURES.length - 1 ? (
                <li key={f} className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2.5">
                    <Check className="text-primary-button" />
                    <span className="font-semibold">{f}</span>
                    <AmandinePhoto />
                  </div>
                  <a href={LIVES_URL} className="ml-[28px] w-fit rounded-[8px] border border-butter-ink/30 px-2.5 py-1 text-xs font-semibold transition hover:bg-white/60">
                    En savoir plus
                  </a>
                </li>
              ) : (
                <li key={f} className="flex gap-2.5">
                  <Check className="text-primary-button" />
                  {f}
                </li>
              )
            )}
          </ul>
          <Link href={`/signup?plan=infinity&billing=${billing}`} className="mt-8 block rounded-[10px] bg-primary-button px-[22px] py-3 text-center text-[19px] font-bold text-white transition hover:brightness-110">
            Essayer {TRIAL_DAYS} jours gratuitement
          </Link>
          <p className="mt-3 text-center text-xs">Sans engagement - Résiliable en un clic</p>
        </div>
      </div>
    </div>
  );
}
