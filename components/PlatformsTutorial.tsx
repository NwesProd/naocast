"use client";

import { useEffect, useState } from "react";

// Tuto de la carte « Plateformes » (Mon podcast, hébergement audio) : explique ce qu'est un hébergeur, fait choisir sa
// situation, puis donne les étapes qui correspondent. Le choix est mémorisé sur cet appareil ; il ne change pas le mode
// d'hébergement du podcast (ça se règle plus haut, dans « Hébergement audio »).
type Situation = "HOST" | "NONE";
type NoHost = "LAUNCH" | "MANUAL";
type Action = "check" | "copy" | null;
interface Step {
  title: string;
  text: string;
  action?: { kind: Action; label: string };
}

const STORAGE_KEY = "naocast-tuto-plateformes";

const FROM_HOST: Step[] = [
  {
    title: "Importe ton flux actuel",
    text: "Dans « Hébergement audio », choisis « Migrer mon podcast sur naocast » et colle l'adresse de ton flux RSS actuel. Chez ton hébergeur (Ausha, Acast...), elle se trouve souvent sous « flux RSS » ou « lien RSS ».",
  },
  {
    title: "Vérifie tes épisodes",
    text: "naocast reconnaît les épisodes que tu as déjà créés et te propose les autres. Contrôle que chaque épisode correspond au bon.",
  },
  {
    title: "Laisse naocast copier tes fichiers audio",
    text: "La copie se fait toute seule depuis ton ancien hébergeur. Tu peux quitter la page, elle continue.",
  },
  {
    title: "Redirige ton ancien flux vers naocast",
    text: "Chez ton ancien hébergeur, cherche « redirection du flux », « changer d'hébergeur » ou « migrer mon podcast », et indique l'adresse du flux naocast. Si l'option n'existe pas, demande à son support une redirection 301 du flux RSS.",
    action: { kind: "copy", label: "Copier l'adresse du flux naocast" },
  },
  {
    title: "Vérifie ton flux naocast",
    text: "Avant de couper quoi que ce soit, contrôle que ton flux est complet.",
    action: { kind: "check", label: "Vérifier mon flux" },
  },
  {
    title: "Les plateformes suivent toutes seules",
    text: "Apple Podcasts, Spotify et Deezer suivent la redirection en quelques heures à quelques jours : tu n'as rien à soumettre et tes abonnés restent. Garde ton ancien compte actif quelques semaines, puis note ci-dessous l'état de chaque plateforme.",
  },
];

const LAUNCH: Step[] = [
  {
    title: "Complète les informations du podcast",
    text: "Auteur, e-mail du propriétaire, description, catégorie et pochette : les plateformes les exigent. C'est la carte « Informations pour les plateformes », juste au-dessus.",
  },
  {
    title: "Publie ton premier épisode",
    text: "Dans le module Diffusion de l'épisode, onglet Audio, publie-le maintenant ou programme-le. Certaines plateformes demandent au moins un épisode dans le flux avant de l'accepter.",
  },
  {
    title: "Vérifie ton flux",
    text: "Contrôle qu'il est prêt à être soumis.",
    action: { kind: "check", label: "Vérifier mon flux" },
  },
  {
    title: "Soumets ton flux, une seule fois, à chaque plateforme",
    text: "Copie l'adresse du flux, puis ouvre le guide « Comment faire » de chaque plateforme ci-dessous. Tu ne le fais qu'une fois.",
    action: { kind: "copy", label: "Copier l'adresse du flux" },
  },
  {
    title: "Attends la validation",
    text: "Spotify répond le plus souvent en quelques heures, Deezer en quelques heures à quelques jours, Apple en général en quelques jours. Note l'état de chaque plateforme ci-dessous pour t'y retrouver.",
  },
  {
    title: "Ensuite, c'est automatique",
    text: "Chaque épisode que tu publies dans naocast apparaît tout seul sur les trois plateformes. Tu n'as plus rien à envoyer à la main.",
  },
];

const MANUAL: Step[] = [
  {
    title: "Mets tes épisodes dans naocast",
    text: "Pour chaque épisode, module Montage, « Importer mon épisode final » : naocast en extrait l'audio. Ensuite tu le publies dans la Diffusion de l'épisode.",
  },
  {
    title: "Complète les informations du podcast et vérifie le flux",
    text: "Même chose que pour un nouveau podcast : auteur, e-mail, description, catégorie, pochette.",
    action: { kind: "check", label: "Vérifier mon flux" },
  },
  {
    title: "Avant de soumettre : évite les doublons",
    text: "Si ton podcast existe déjà sur une plateforme avec des fichiers envoyés à la main, déclarer le flux naocast peut créer un second programme et te faire perdre abonnés et avis. Regarde d'abord si la plateforme permet de changer la source du podcast (cherche « changer de flux » ou « migrer »). Sinon, écris à son support.",
  },
  {
    title: "Soumets le flux naocast",
    text: "Copie l'adresse du flux et suis le guide « Comment faire » de chaque plateforme ci-dessous.",
    action: { kind: "copy", label: "Copier l'adresse du flux" },
  },
  {
    title: "Retire les anciens envois faits à la main",
    text: "Une fois que le flux naocast est lu par la plateforme, supprime les épisodes envoyés à la main pour ne pas les avoir en double. À partir de là, tu n'envoies chaque épisode qu'une seule fois, dans naocast.",
  },
];

const card = "rounded-xl border p-3 text-left transition";
const pillBtn =
  "text-xs font-semibold rounded-pill bg-white border border-border px-3 py-1.5 hover:bg-[#FAFAF8] transition disabled:opacity-50 disabled:cursor-not-allowed";

export function PlatformsTutorial({
  hostingMode,
  migrationDone,
  onCheck,
  onCopy,
  checking,
  copied,
}: {
  hostingMode: "NAOCAST" | "MIGRATE" | null;
  migrationDone: boolean;
  onCheck: () => void;
  onCopy: () => void;
  checking: boolean;
  copied: boolean;
}) {
  const [situation, setSituation] = useState<Situation>(hostingMode === "NAOCAST" ? "NONE" : "HOST");
  const [noHost, setNoHost] = useState<NoHost>("LAUNCH");
  const [open, setOpen] = useState(!migrationDone);

  // Le choix fait ici est mémorisé sur l'appareil (lecture au montage, jamais bloquante).
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null") as { situation?: Situation; noHost?: NoHost } | null;
      if (saved?.situation === "HOST" || saved?.situation === "NONE") setSituation(saved.situation);
      if (saved?.noHost === "LAUNCH" || saved?.noHost === "MANUAL") setNoHost(saved.noHost);
    } catch {
      // stockage indisponible : on garde le choix par défaut
    }
  }, []);

  function save(next: { situation: Situation; noHost: NoHost }) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // sans importance
    }
  }

  const steps = situation === "HOST" ? FROM_HOST : noHost === "LAUNCH" ? LAUNCH : MANUAL;
  const heading =
    situation === "HOST"
      ? "Passer de ton hébergeur à naocast, sans perdre tes abonnés"
      : noHost === "LAUNCH"
        ? "Lancer ton podcast avec naocast"
        : "Arrêter d'envoyer chaque épisode à la main";

  function runAction(kind: Action) {
    if (kind === "check") onCheck();
    if (kind === "copy") onCopy();
  }

  const choice = (active: boolean) => `${card} ${active ? "border-primary-button bg-[#FFF6F0] ring-1 ring-primary-button" : "border-border bg-white hover:bg-[#FAFAF8]"}`;

  return (
    <div className="mt-3 rounded-lg bg-[#FAFAF8] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">Tuto : brancher ton podcast sur les plateformes</p>
        {migrationDone && (
          <button type="button" onClick={() => setOpen(!open)} className={pillBtn}>
            {open ? "Masquer le tuto" : "Afficher le tuto"}
          </button>
        )}
      </div>

      {open && (
        <>
          <p className="mt-2 text-sm text-text-muted">
            Un hébergeur stocke les fichiers audio de ton podcast et fournit une adresse, le flux RSS, que lisent Apple Podcasts, Spotify et Deezer. Avec naocast, c&apos;est naocast qui héberge : tu publies un épisode une fois et il apparaît partout.
          </p>

          <p className="mt-3 text-xs font-semibold text-ink">Où en es-tu ?</p>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={situation === "HOST"}
              onClick={() => {
                setSituation("HOST");
                save({ situation: "HOST", noHost });
              }}
              className={choice(situation === "HOST")}
            >
              <p className="text-sm font-semibold text-ink">J&apos;ai déjà un hébergeur</p>
              <p className="mt-0.5 text-xs text-text-muted">Par exemple Ausha ou Acast</p>
            </button>
            <button
              type="button"
              aria-pressed={situation === "NONE"}
              onClick={() => {
                setSituation("NONE");
                save({ situation: "NONE", noHost });
              }}
              className={choice(situation === "NONE")}
            >
              <p className="text-sm font-semibold text-ink">Je n&apos;ai pas d&apos;hébergeur</p>
              <p className="mt-0.5 text-xs text-text-muted">Je lance mon podcast, ou je diffuse à la main sur chaque plateforme</p>
            </button>
          </div>

          {situation === "NONE" && (
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                [
                  ["LAUNCH", "Je lance mon podcast"],
                  ["MANUAL", "Je diffuse à la main sur chaque plateforme"],
                ] as [NoHost, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={noHost === key}
                  onClick={() => {
                    setNoHost(key);
                    save({ situation, noHost: key });
                  }}
                  className={`rounded-pill border px-3 py-1.5 text-xs font-semibold transition ${noHost === key ? "border-primary-button bg-[#FFF6F0] text-ink" : "border-border bg-white text-text-muted hover:text-ink"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <p className="mt-4 text-sm font-semibold text-ink">{heading}</p>
          <ol className="mt-2 space-y-3">
            {steps.map((s, i) => {
              const done = situation === "HOST" && migrationDone && i < 4;
              return (
                <li key={s.title} className="flex gap-3">
                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-[#2E7D4F] text-white" : "bg-white text-ink border border-border"}`}>
                    {done ? "✓" : i + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {s.title}
                      {done && <span className="ml-2 text-xs font-normal text-green-800">Fait</span>}
                    </p>
                    <p className="mt-0.5 text-sm text-text-muted">{s.text}</p>
                    {s.action && (
                      <button type="button" onClick={() => runAction(s.action!.kind)} disabled={s.action.kind === "check" && checking} className={`${pillBtn} mt-1.5`}>
                        {s.action.kind === "check" ? (checking ? "Vérification…" : s.action.label) : copied ? "Copié" : s.action.label}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs text-text-muted">Les intitulés exacts peuvent changer chez ton hébergeur ou chez les plateformes.</p>
        </>
      )}
    </div>
  );
}
