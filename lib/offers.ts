// Offres naocast affichées sur la landing page, l'inscription et la facturation (une seule source de texte).
// Les Price IDs Stripe vivent dans les variables d'environnement (cf. lib/stripe.ts).
export const TRIAL_DAYS = 7;

export const BASIC_FEATURES = [
  "10 Go de stockage",
  "1 podcast",
  "Épisodes illimités",
  "Tous les modules : script, invités, tournage, montage, extraits, miniature",
  "Connecteur Claude",
  "Transcription des épisodes",
  "Diffusion en 1 clic sur Spotify, Apple Podcasts et Deezer",
  "Statistiques",
];

export const INFINITY_FEATURES = [
  "Tout naocast basic",
  "50 Go de stockage",
  "Multi-podcast",
  "Vote sur la roadmap",
  "À venir : Lives avec Amandine",
];

// Page « En savoir plus » sur les lives avec Amandine (à renseigner quand elle existera).
// Photo d'Amandine affichée à côté : à déposer dans public/amandine.jpg.
export const AMANDINE_PHOTO = "/amandine.jpg";
export const LIVES_URL = "#";

export const PRICES = {
  basicMonth: { amount: "19 €", suffix: "HT / mois" },
  basicYear: { amount: "190 €", suffix: "HT / an", hint: "soit environ 16 € HT par mois, 2 mois offerts" },
  infinityMonth: { amount: "59 €", suffix: "HT / mois" },
  infinityYear: { amount: "590 €", suffix: "HT / an", hint: "soit environ 49 € HT par mois, 2 mois offerts" },
};

export type OfferKey = "basic" | "infinity";
export type Billing = "month" | "year";

export function planKeyFor(offer: OfferKey, billing: Billing): "BASIC_MONTH" | "BASIC_YEAR" | "INFINITY_MONTH" | "INFINITY_YEAR" {
  if (offer === "infinity") return billing === "year" ? "INFINITY_YEAR" : "INFINITY_MONTH";
  return billing === "year" ? "BASIC_YEAR" : "BASIC_MONTH";
}
