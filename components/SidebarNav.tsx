"use client";

import { PodcastSwitcher, type SwitcherPodcast } from "@/components/PodcastSwitcher";
import { formatSize } from "@/lib/formatSize";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hasModuleAccess, type ModuleKey } from "@/lib/plan";
import type { Plan } from "@/app/generated/prisma/client";

const LINKS = [
  { href: "/podcast/dashboard", label: "Mon podcast" },
  { href: "/podcast/diagnostic", label: "Mon workflow" },
  { href: "/dashboard", label: "Épisodes" },
];

// Modules dont l'accès dépend du forfait (cf. lib/plan.ts) parmi ceux
// réellement construits, les autres ("Bientôt disponible") ne sont pas
// concernés tant qu'ils n'existent pas.
const MODULE_KEY_BY_LABEL: Record<string, ModuleKey> = {
  Script: "script",
  Invités: "invites",
  Tournage: "tournage",
  Diffusion: "diffusion",
  Extraits: "extraits",
  Miniature: "miniature",
  Montage: "montage",
  Transcript: "transcript",
};

// Persisté en localStorage : la sélection doit survivre à la navigation vers
// "Mon podcast" ou "Épisodes" (sinon l'onglet "Montage" se reverrouillerait
// dès qu'on quitte /episodes/[id]/*, alors que le but est justement de
// pouvoir y revenir). Purement une commodité de navigation : aucune donnée
// métier n'en dépend, tout est en base par ailleurs. Comme localStorage
// n'est pas isolé par compte, l'id stocké est toujours revérifié via l'API
// (cf. plus bas) avant de déverrouiller "Montage", sinon changer de compte
// dans le même navigateur laisserait l'onglet ouvert sur l'épisode d'un
// autre compte.
const STORAGE_KEY = "podko:selectedEpisodeId";

// Émis par EpisodeInfoForm après un enregistrement réussi : la sidebar garde
// son propre état (fetché une fois par id), donc un `router.refresh()` seul
// ne le met pas à jour puisque le composant ne démonte pas. Cet événement
// lui dit explicitement de recharger l'épisode sélectionné.
export const EPISODE_UPDATED_EVENT = "podko:episode-updated";

// Médaille du niveau du workflow : bronze (N1), argent (N2), or (N3).
const MEDALS: Record<number, { label: string; className: string }> = {
  1: { label: "Bronze", className: "bg-[#B8743A] text-white" },
  2: { label: "Argent", className: "bg-[#C9CED3] text-[#1F2A2E]" },
  3: { label: "Or", className: "bg-[#F0B400] text-[#1F2A2E]" },
};

// maxed : toutes les étapes du workflow sont au niveau 3 (aucune étape à progresser) : liseret doré qui brille doucement.
function LevelBadge({ level, maxed = false }: { level: number; maxed?: boolean }) {
  const m = MEDALS[level];
  if (!m) return null;
  return (
    <span title={`Niveau ${level} : ${m.label}`} className={`rounded-pill px-2 py-0.5 text-[10px] font-bold leading-none ${m.className} ${maxed && level === 3 ? "badge-gold-glow" : ""}`}>
      N{level}
    </span>
  );
}

function LockIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" className="shrink-0">
      <rect x="5" y="11" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

// Pastille "module terminé" (ex. intro validée, épisode exporté), un simple
// repère visuel dans la sidebar, pas un lien ni une action.
// `onActive` : sur l'élément orange sélectionné, pastille blanche pour rester lisible.
function CheckIcon({ onActive = false }: { onActive?: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className={`shrink-0 ${onActive ? "text-white" : "text-accent-teal"}`}>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path d="M8 12.5l2.5 2.5 5.5-6" stroke={onActive ? "#e85a2a" : "white"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CrownIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0 text-primary-button">
      <path
        d="M4 8l3.5 3L12 5l4.5 6L20 8l-1.5 10h-13L4 8z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// Jauge de stockage (poids utilisé / inclus dans le forfait) qui mène à la page « Gérer mon stockage ».
function StorageGauge({ storage }: { storage: SidebarStorage }) {
  const { usedBytes, limitBytes } = storage;
  const percent = limitBytes ? Math.min(100, Math.round((usedBytes / limitBytes) * 100)) : 0;
  const tone = percent >= 100 ? "bg-[#8A2E1F]" : percent >= 80 ? "bg-primary-button" : "bg-accent-teal";
  return (
    <Link href="/storage" className="block space-y-1 rounded-md hover:bg-white/70 transition -mx-1 px-1 py-0.5">
      <p className="text-[11px] text-peach-muted">
        Stockage : {formatSize(usedBytes)}
        {limitBytes ? ` / ${formatSize(limitBytes)}` : ""}
      </p>
      {limitBytes ? (
        <div className="h-1.5 w-full rounded-pill bg-peach-muted/20 overflow-hidden">
          <div className={`h-full rounded-pill ${tone}`} style={{ width: `${Math.max(percent, 4)}%` }} />
        </div>
      ) : null}
      <p className={`text-[11px] font-semibold ${percent >= 80 ? "text-[#8A2E1F]" : "text-peach-muted underline"}`}>
        {percent >= 100 ? "Stockage plein, libérer de la place" : percent >= 80 ? "Bientôt plein, gérer mon stockage" : "Gérer mon stockage"}
      </p>
    </Link>
  );
}

// Aperçu du forfait en bas de sidebar (cf. maquette fournie) : nom du
// forfait, quota d'épisodes consommé (masqué si illimité), et accès rapide
// à /billing pour upgrader. La prop `usage` (calculée côté serveur dans le
// layout) ne sert que de valeur initiale : le layout étant un segment
// persistant entre navigations côté client (Next.js ne le re-rend pas tout
// seul à chaque changement de page), sans ce fetch dédié, créer/supprimer un
// épisode depuis une autre page laisserait ce compteur affiché ici à sa
// valeur d'avant l'action (constaté en conditions réelles : recréer un
// épisode juste après en avoir supprimé un ne remettait pas le compteur à
// jour). EPISODE_UPDATED_EVENT est déjà émis après ces actions ailleurs.
function PlanUsageCard({ usage: initialUsage, storage: initialStorage }: { usage: SidebarUsage; storage: SidebarStorage | null }) {
  const [usage, setUsage] = useState(initialUsage);
  const [storage, setStorage] = useState(initialStorage);

  useEffect(() => {
    function reload() {
      fetch("/api/usage")
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) {
            setUsage(data);
            if (data.storage) setStorage(data.storage);
          }
        })
        .catch(() => {
          // best-effort : une erreur transitoire garde juste l'affichage précédent.
        });
    }
    window.addEventListener(EPISODE_UPDATED_EVENT, reload);
    return () => window.removeEventListener(EPISODE_UPDATED_EVENT, reload);
  }, []);

  const unlimited = usage.limit === null;
  const percent = unlimited ? 0 : Math.min(100, Math.round((usage.used / Math.max(usage.limit!, 1)) * 100));

  return (
    <div className="rounded-xl border border-peach-muted/20 bg-white/60 p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-peach-ink">
        <CrownIcon />
        {usage.planLabel}
      </div>
      {unlimited ? (
        <p className="text-[11px] text-peach-muted">Épisodes illimités</p>
      ) : (
        <>
          <p className="text-[11px] text-peach-muted">
            {usage.used}/{usage.limit} épisode{usage.limit! > 1 ? "s" : ""} {usage.periodLabel}
          </p>
          <div className="h-1.5 w-full rounded-pill bg-peach-muted/20 overflow-hidden">
            <div
              className={`h-full rounded-pill ${percent >= 100 ? "bg-[#8A2E1F]" : "bg-primary-button"}`}
              style={{ width: `${Math.max(percent, 6)}%` }}
            />
          </div>
        </>
      )}
      {storage && <StorageGauge storage={storage} />}
      {usage.plan !== "LIFETIME" && (
        <Link
          href="/billing"
          className="block text-center rounded-pill bg-primary-button text-white text-xs font-semibold py-1.5 hover:opacity-90 transition"
        >
          Mon abonnement
        </Link>
      )}
    </div>
  );
}

interface SelectedEpisode {
  title: string | null;
  season: number | null;
  episodeNumber: number | null;
  status: string;
  montageValidatedExternally: boolean;
  guestsCastingValidated: boolean;
  shootDone: boolean;
  extraitsValidated: boolean;
  diffusionValidated: boolean;
  miniatureValidated: boolean;
  transcriptSegments: unknown[];
  scriptValidated: boolean;
  coverKey: string | null;
  thumbnailKey: string | null;
}

interface PodcastHeader {
  title: string;
  coverUrl: string | null;
}

export interface SidebarStorage {
  usedBytes: number;
  limitBytes: number | null; // null : pas de plafond
}

export interface SidebarUsage {
  plan: Plan;
  planLabel: string;
  used: number;
  limit: number | null;
  periodLabel: string;
}

export function SidebarNav({
  podcastHeader,
  podcasts,
  activePodcastId,
  canCreatePodcast,
  plan,
  extraModules,
  usage,
  storage,
  workflowLevel = null,
  workflowMaxed = false,
}: {
  // Niveau (1 à 3) du dernier diagnostic du workflow, affiché en médaille à côté de « Mon workflow ».
  workflowLevel?: number | null;
  workflowMaxed?: boolean;
  podcastHeader: PodcastHeader | null;
  // Podcasts du compte (sélecteur) : le podcast actif est celui dont le nom est affiché.
  podcasts: SwitcherPodcast[];
  activePodcastId: string | null;
  canCreatePodcast: boolean;
  plan: Plan;
  // Modules activés à la main par l'admin pour ce compte (hors forfait).
  extraModules: string[];
  usage: SidebarUsage;
  storage: SidebarStorage | null;
}) {
  const pathname = usePathname();
  const urlEpisodeId = pathname.match(/^\/episodes\/([^/]+)/)?.[1] || null;
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [episode, setEpisode] = useState<SelectedEpisode | null>(null);

  // Lit un système externe (localStorage) au montage, ne peut pas se faire
  // pendant le rendu (SSR/hydratation) : un effect est le bon outil ici.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCandidateId(localStorage.getItem(STORAGE_KEY));
    } catch {
      // localStorage indisponible (navigation privée...) : pas de sélection
      // persistée entre pages, tant pis, ça reste fonctionnel dans la page.
    }
  }, []);

  // Naviguer vers un épisode (liste, création) le sélectionne pour de bon :
  // synchronise l'état React avec le système externe (localStorage).
  useEffect(() => {
    if (!urlEpisodeId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCandidateId(urlEpisodeId);
    try {
      localStorage.setItem(STORAGE_KEY, urlEpisodeId);
    } catch {
      // idem : best-effort.
    }
  }, [urlEpisodeId]);

  // Revérifie systématiquement que l'épisode candidat est bien accessible
  // (existe, appartient au compte courant) avant de déverrouiller "Montage",
  // localStorage seul ne suffit pas à en garantir la propriété. Redéclenché
  // aussi par EPISODE_UPDATED_EVENT (titre/saison/n° modifiés sur place,
  // sans changement d'URL ni de candidateId).
  useEffect(() => {
    if (!candidateId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEpisode(null);
      return;
    }

    let cancelled = false;
    function load() {
      fetch(`/api/episodes/${candidateId}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled) return;
          setEpisode(data);
          if (!data) {
            try {
              localStorage.removeItem(STORAGE_KEY);
            } catch {
              // best-effort
            }
          }
        })
        .catch(() => {
          if (!cancelled) setEpisode(null);
        });
    }

    load();
    window.addEventListener(EPISODE_UPDATED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(EPISODE_UPDATED_EVENT, load);
    };
  }, [candidateId]);

  const montageHref = episode ? `/episodes/${candidateId}/montage` : null;
  const reviewHref = episode ? `/episodes/${candidateId}/review` : null;
  const transcriptHref = episode ? `/episodes/${candidateId}/transcript` : null;
  const guestsHref = episode ? `/episodes/${candidateId}/guests` : null;
  const tournageHref = episode ? `/episodes/${candidateId}/tournage` : null;
  const diffusionHref = episode ? `/episodes/${candidateId}/diffusion` : null;
  const extraitsHref = episode ? `/episodes/${candidateId}/extraits` : null;
  const miniatureHref = episode ? `/episodes/${candidateId}/miniature` : null;
  const scriptHref = episode ? `/episodes/${candidateId}/script` : null;
  // Le module "Montage" de la sidebar couvre deux routes : le tunnel
  // (/montage) ET la relecture qui le suit une fois l'épisode traité
  // (/review), il n'existe pas de module "Relecture" séparé, la relecture
  // EST la suite du montage. Une fois sur l'une ou l'autre, le surlignage
  // doit y être exclusivement, pas rester en plus sur "Épisodes" (sinon les
  // deux ressortent actifs à la fois, ambigu, on ne sait plus lequel
  // indique la position réelle).
  const insideMontage =
    (!!montageHref && pathname.startsWith(montageHref)) || (!!reviewHref && pathname.startsWith(reviewHref));
  // Sur n'importe quel module (Script, Invités, Montage, Transcript), seul le module est
  // surligné : "Épisodes" ne l'est que sur la liste et la page d'infos d'un épisode.
  const insideModule = insideMontage || /^\/episodes\/[^/]+\/(script|guests|tournage|transcript|diffusion|extraits|miniature)(\/|$)/.test(pathname);
  const label =
    episode &&
    [episode.season != null ? `S${episode.season}` : null, episode.episodeNumber != null ? `E${episode.episodeNumber}` : null]
      .filter(Boolean)
      .join("");

  // Un module est "terminé" quand son résultat est effectivement celui qui sera utilisé : pour le
  // Montage, l'épisode a été exporté (le tunnel + la relecture qu'il couvre sont bien allés
  // jusqu'au bout, pas seulement soumis au traitement).
  // Validé "hors naocast" (post-production faite ailleurs) : même tick, sans
  // avoir fait le module.
  const montageDone = !!episode && (episode.montageValidatedExternally || episode.status === "EXPORTED");
  const guestsDone = !!episode && episode.guestsCastingValidated;
  const tournageDone = !!episode && episode.shootDone;
  // Pas de notion de "validation" dédiée pour le transcript (contrairement au
  // casting) : la présence d'un transcript suffit à le
  // considérer terminé.
  const transcriptDone = !!episode && episode.transcriptSegments.length > 0;
  const scriptDone = !!episode && episode.scriptValidated;
  const extraitsDone = !!episode && episode.extraitsValidated;
  const diffusionDone = !!episode && episode.diffusionValidated;
  // Validé tout seul quand la pochette audio et la miniature vidéo sont importées, ou à la main (bouton du module).
  const miniatureDone = !!episode && ((!!episode.coverKey && !!episode.thumbnailKey) || episode.miniatureValidated);

  // Modules du parcours épisode, groupés par phase de production. "Montage"
  // et "Transcript" sont construits (déverrouillés une fois un
  // épisode sélectionné), les autres sont des emplacements réservés, à
  // coder plus tard.
  const MODULE_GROUPS: { label: string; modules: { label: string; href: string | null; done?: boolean }[] }[] = [
    {
      label: "Prod",
      modules: [
        { label: "Script", href: scriptHref, done: scriptDone },
        { label: "Invités", href: guestsHref, done: guestsDone },
        { label: "Tournage", href: tournageHref, done: tournageDone },
      ],
    },
    {
      label: "Post-prod",
      modules: [
        { label: "Montage", href: montageHref, done: montageDone },
        { label: "Transcript", href: transcriptHref, done: transcriptDone },
        { label: "Extraits", href: extraitsHref, done: extraitsDone },
        { label: "Miniature", href: miniatureHref, done: miniatureDone },
      ],
    },
    {
      label: "Distri",
      modules: [
        { label: "Diffusion", href: diffusionHref, done: diffusionDone },
        { label: "Lead magnet", href: null },
        { label: "Sponsoring", href: null },
      ],
    },
  ];

  return (
    <nav className="flex-1 min-h-0 px-3 flex flex-col">
      {/* Fixe en haut : nom du podcast (paramètres du podcast), Mon podcast (dashboard) et Épisodes, jamais affecté par le défilement des modules. */}
      <div className="shrink-0 space-y-1">
        {podcastHeader && (
          <>
            <PodcastSwitcher
              podcasts={podcasts.length > 0 ? podcasts : [{ id: "current", title: podcastHeader.title, coverUrl: podcastHeader.coverUrl }]}
              activeId={activePodcastId ?? "current"}
              canCreate={canCreatePodcast}
              onSettingsPage={pathname === "/podcast"}
            />
            <hr className="my-2 border-peach-muted/20" />
          </>
        )}

        {LINKS.map((link) => {
          const active =
            pathname === link.href || (link.href === "/dashboard" && pathname.startsWith("/episodes") && !insideModule);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`block rounded-md px-3 py-2 text-sm font-medium ${
                active ? "bg-primary-button text-white" : "text-peach-muted hover:text-peach-ink"
              }`}
            >
              {link.href === "/podcast/diagnostic" && workflowLevel ? (
                <span className="flex items-center justify-between gap-2">
                  {link.label}
                  <LevelBadge level={workflowLevel} maxed={workflowMaxed} />
                </span>
              ) : (
                link.label
              )}
            </Link>
          );
        })}

        <hr className="my-2 border-peach-muted/20" />
      </div>

      {/* Défilant : liste des modules, peut dépasser la hauteur disponible
          (beaucoup de modules à terme) sans pousser le haut/bas hors écran. */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-1">
        {episode && (
          <div className="sticky top-0 z-10 bg-peach-sidebar px-3 py-1.5 text-sm text-peach-muted truncate cursor-default" title={episode.title || "Sans titre"}>
            {label ? `${label} · ${episode.title || "Sans titre"}` : episode.title || "Sans titre"}
          </div>
        )}

        {!episode && (
          <p className="px-3 py-1.5 text-xs text-peach-muted">
            Sélectionne un épisode pour débloquer les modules
          </p>
        )}

        {MODULE_GROUPS.map((group) => (
          <div key={group.label} className="pt-2">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wide text-peach-muted/70">{group.label}</p>
            {group.modules.map((mod) => {
              const moduleKey = MODULE_KEY_BY_LABEL[mod.label];
              const planLocked = !!moduleKey && !hasModuleAccess(plan, moduleKey, extraModules);

              if (mod.href && !planLocked) {
                return (
                  <Link
                    key={mod.label}
                    href={mod.href}
                    className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 text-sm font-medium ${
                      (mod.label === "Montage" ? insideMontage : pathname.startsWith(mod.href))
                        ? "bg-primary-button text-white"
                        : "text-peach-muted hover:text-peach-ink"
                    }`}
                  >
                    <span>{mod.label}</span>
                    {mod.done && <CheckIcon onActive={mod.label === "Montage" ? insideMontage : pathname.startsWith(mod.href)} />}
                  </Link>
                );
              }

              return (
                <div
                  key={mod.label}
                  className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-peach-muted/50 cursor-not-allowed"
                  title={
                    planLocked
                      ? "Inclus dans naocast basic et naocast infinity"
                      : mod.label === "Montage" ||
                          mod.label === "Transcript" ||
                          mod.label === "Invités" ||
                          mod.label === "Tournage" ||
                          mod.label === "Diffusion" ||
                          mod.label === "Extraits" ||
                          mod.label === "Script"
                        ? "Sélectionnez un épisode pour y accéder"
                        : "Bientôt disponible"
                  }
                >
                  <LockIcon />
                  {mod.label}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Fixe en bas : forfait + Paramètres, juste au-dessus de Déconnexion
          (rendue par le layout parent, hors de ce composant). */}
      <div className="shrink-0 pt-3 pb-1 space-y-2">
        <hr className="border-peach-muted/20" />
        <PlanUsageCard usage={usage} storage={storage} />
        <Link
          href="/account"
          className={`block rounded-md px-3 py-2 text-sm font-medium ${
            pathname === "/account" ? "bg-primary-button text-white" : "text-peach-muted hover:text-peach-ink"
          }`}
        >
          Paramètres
        </Link>
      </div>
    </nav>
  );
}
