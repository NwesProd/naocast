"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { goExternal } from "@/lib/goExternal";
import { BASIC_FEATURES, INFINITY_FEATURES, PRICES, TRIAL_DAYS, planKeyFor, type Billing, type OfferKey } from "@/lib/offers";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { Button } from "@/components/Button";

const inputClass = "w-full rounded-md border border-border px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-button/30";

const PROFILE_TYPES = [
  { value: "PODCASTEUR", label: "Podcasteur" },
  { value: "MONTEUR", label: "Monteur" },
  { value: "AGENCE", label: "Agence" },
  { value: "AUTRE", label: "Autre" },
] as const;

// Étape 1 du parcours utilisateur : inscription.
export default function SignupPage() {
  return (
    <Suspense>
      <SignupForm />
    </Suspense>
  );
}

function SignupForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [offer, setOffer] = useState<OfferKey>(params.get("plan") === "infinity" ? "infinity" : "basic");
  const [billing, setBilling] = useState<Billing>(params.get("billing") === "year" ? "year" : "month");
  // Arrivée depuis le diagnostic public : compte gratuit sans essai, rattachement du résultat (claim) et e-mail prérempli.
  const fromDiagnostic = params.get("from") === "diagnostic";
  const claim = params.get("claim");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [profileType, setProfileType] = useState<(typeof PROFILE_TYPES)[number]["value"]>("PODCASTEUR");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const res = await fetch("/api/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, profileType, ...(claim ? { claim } : {}) }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Impossible de créer le compte.");
      setLoading(false);
      return;
    }

    await signIn("credentials", { email, password, redirect: false });

    // Compte du lead magnet : pas d'essai ni de carte à ce stade, on ouvre directement « Mon diagnostic ».
    if (fromDiagnostic) {
      router.push("/podcast/diagnostic");
      router.refresh();
      return;
    }

    // Le compte est créé : on enchaîne sur le paiement du forfait choisi (carte demandée dès maintenant,
    // débitée seulement après l'essai de 7 jours).
    const checkout = await fetch("/api/stripe/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planKey: planKeyFor(offer, billing), from: "signup" }),
    });
    const data = await checkout.json().catch(() => ({}));
    if (checkout.ok && data.url) {
      goExternal(data.url);
      return;
    }
    // Paiement indisponible : le compte existe, on le dirige vers la facturation pour choisir plus tard.
    setLoading(false);
    router.push("/billing");
    router.refresh();
  }

  return (
    <main className="flex-1 flex items-center justify-center p-6">
      <form onSubmit={handleSubmit} className="w-full max-w-lg space-y-4">
        <h1 className="text-2xl font-bold">naocast.</h1>
        {error && <p className="text-sm text-[#8A2E1F]">{error}</p>}

        {fromDiagnostic && (
          <p className="rounded-xl bg-mint p-4 text-sm text-mint-ink">
            Crée ton compte gratuit pour retrouver ton diagnostic. Tu pourras démarrer ton essai de {TRIAL_DAYS} jours quand tu voudras.
          </p>
        )}

        <div className={fromDiagnostic ? "hidden" : ""}>
          <p className="mb-2 text-sm font-medium text-ink">Ton forfait</p>
          <div className="mb-3 inline-flex rounded-pill border border-border p-1 text-sm font-semibold">
            {(["month", "year"] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBilling(b)}
                className={`rounded-pill px-4 py-1.5 ${billing === b ? "bg-ink text-white" : "text-text-muted"}`}
              >
                {b === "month" ? "Mensuel" : "Annuel · 2 mois offerts"}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setOffer("basic")}
              className={`rounded-xl p-4 text-left bg-mint text-mint-ink ${offer === "basic" ? "ring-2 ring-primary-button" : "ring-1 ring-transparent"}`}
            >
              <span className="block font-display text-lg font-bold">naocast basic</span>
              <span className="block font-display text-2xl font-bold">{billing === "year" ? PRICES.basicYear.amount : PRICES.basicMonth.amount}</span>
              <span className="block text-xs text-mint-muted">{billing === "year" ? PRICES.basicYear.suffix : PRICES.basicMonth.suffix}</span>
              <span className="mt-2 block text-xs font-semibold">{TRIAL_DAYS} jours d&apos;essai gratuit, carte débitée après</span>
              <span className="mt-1 block text-xs text-mint-muted">{BASIC_FEATURES.slice(0, 3).join(" · ")}</span>
            </button>
            <button
              type="button"
              onClick={() => setOffer("infinity")}
              className={`rounded-xl p-4 text-left bg-butter text-butter-ink ${offer === "infinity" ? "ring-2 ring-primary-button" : "ring-1 ring-transparent"}`}
            >
              <span className="block font-display text-lg font-bold">naocast infinity</span>
              <span className="block font-display text-2xl font-bold">{billing === "year" ? PRICES.infinityYear.amount : PRICES.infinityMonth.amount}</span>
              <span className="block text-xs">{billing === "year" ? PRICES.infinityYear.suffix : PRICES.infinityMonth.suffix}</span>
              <span className="mt-2 block text-xs font-semibold">{TRIAL_DAYS} jours d&apos;essai gratuit, carte débitée après</span>
              <span className="mt-1 block text-xs">{INFINITY_FEATURES.slice(0, 3).join(" · ")} · Lives avec Amandine</span>
            </button>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium mb-1 text-ink">Je suis</label>
          <select
            value={profileType}
            onChange={(e) => setProfileType(e.target.value as typeof profileType)}
            className={inputClass}
          >
            {PROFILE_TYPES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <input
          type="email"
          required
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
        <input
          type="password"
          required
          minLength={8}
          placeholder="Mot de passe (8 caractères min.)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
        <Button type="submit" disabled={loading} className="w-full">
          {loading ? "Création..." : fromDiagnostic ? "Créer mon compte gratuit" : `Essayer ${TRIAL_DAYS} jours gratuitement`}
        </Button>
        <p className="text-sm text-text-muted">
          Déjà un compte ? <Link href="/login" className="underline text-primary-button">Connexion</Link>
        </p>
      </form>
    </main>
  );
}
