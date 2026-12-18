import { activePodcastWhere } from "@/lib/podcastScope";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { episodeDisplayStatus, EPISODE_COUNTS_SELECT } from "@/lib/moduleProgress";
import { getUserAccess } from "@/lib/entitlements";
import { hasModuleAccess } from "@/lib/plan";
import { statusLabel } from "@/components/StatusBadge";
import { getEpisodeUsage } from "@/lib/entitlements";
import { isMontageDone } from "@/lib/moduleProgress";
import { todayInParis } from "@/lib/moduleProgress";
import { HoverTip } from "@/components/HoverTip";
import { viewsAtDaysAfter, viewsGainedSince } from "@/lib/diffusionStats";
import { Checklist, PlanStrip, type ChecklistStep } from "./OnboardingSections";
import { FeedbackBanner } from "./FeedbackBanner";
import { playsByApp } from "@/lib/audioStats";

// Tableau de bord du podcast (rythme de publication, dernier épisode,
// prochaine sortie), accessible via "Mon podcast" dans la sidebar. Distinct de
// /podcast (paramètres du podcast), qu'on ouvre en cliquant sur le nom du
// podcast tout en haut de la sidebar.

// Les vues YouTube viennent du module Diffusion (relevés quotidiens). Les écoutes audio nécessitent une
// intégration d'hébergeur qui n'existe pas encore : on ne fait pas semblant d'avoir des chiffres, on
// l'indique clairement plutôt que d'inventer des données.
const STATS_UNAVAILABLE = "Bientôt disponible";

// Même porte d'entrée que la liste des épisodes : le premier module non validé auquel le forfait
// donne accès (cf. app/(app)/episodes/[id]/start/page.tsx).
function episodeHref(ep: { id: string }): string {
  return `/episodes/${ep.id}/start`;
}

function episodeLabel(ep: { title: string | null; season: number | null; episodeNumber: number | null }): string {
  const sn = [ep.season != null ? `S${ep.season}` : null, ep.episodeNumber != null ? `E${ep.episodeNumber}` : null]
    .filter(Boolean)
    .join("");
  const title = ep.title || "Sans titre";
  return sn ? `${sn} · ${title}` : title;
}

function daysUntil(date: Date): number {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - startOfToday.getTime()) / 86_400_000);
}

function daysUntilLabel(n: number): string {
  if (n === 0) return "aujourd'hui";
  if (n > 0) return `J-${n}`;
  return `J+${-n}`; // ne devrait pas arriver (filtré en amont), gardé par robustesse
}

function RhythmIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <rect x="4" y="10" width="4" height="10" rx="1" fill="currentColor" />
      <rect x="10" y="5" width="4" height="15" rx="1" fill="currentColor" />
      <rect x="16" y="13" width="4" height="7" rx="1" fill="currentColor" />
    </svg>
  );
}

interface BestEpisode {
  id: string;
  label: string;
  videoId: string | null;
  views: number;
  total: number;
  // Écoutes audio de l'épisode à ce jour (null si inconnues).
  plays: number | null;
}

// Carte d'un épisode « le plus performant » : miniature, titre et chiffres (vues YouTube, écoutes audio à venir,
// vues totales avec les contenus annexes). Ouvre l'onglet Diffusion de l'épisode.
function BestEpisodeCard({ title, empty, best }: { title: string; empty: string; best: BestEpisode | null }) {
  const nf = (n: number) => n.toLocaleString("fr-FR");
  return (
    <div className="rounded-xl bg-sky p-6">
      <p className="mb-2 text-sm text-sky-muted">{title}</p>
      {best ? (
        <Link href={`/episodes/${best.id}/diffusion`} className="flex flex-col gap-3 hover:opacity-90 transition">
          {best.videoId && (
            // eslint-disable-next-line @next/next/no-img-element -- miniature YouTube servie par i.ytimg.com
            <img src={`https://i.ytimg.com/vi/${best.videoId}/mqdefault.jpg`} alt="" className="aspect-video w-56 max-w-full rounded-md border border-sky-ink/10 object-cover" />
          )}
          <div>
            <p className="font-semibold text-sky-ink">{best.label}</p>
            <HoverTip text="YouTube"><p className="mt-2 text-sm text-sky-muted">Vues : {nf(best.views)}</p></HoverTip>
            {best.plays !== null && <HoverTip text="Audio"><p className="text-sm text-sky-muted">Écoutes : {nf(best.plays)}</p></HoverTip>}
            <HoverTip text={best.plays !== null ? "YouTube + annexes + audio" : "YouTube + annexes"}><p className="text-sm text-sky-muted">Total : {nf(best.total)}</p></HoverTip>
          </div>
        </Link>
      ) : (
        <p className="text-sm text-sky-muted">{empty}</p>
      )}
    </div>
  );
}

export default async function PodcastDashboardPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  // Compte sans essai démarré : « Mon podcast » est un aperçu (modules verrouillés), sans podcast à configurer.
  const account = await prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { email: true, firstName: true, paymentPending: true } });
  if (account.paymentPending) {
    const lastDiag = await prisma.diagnosticSubmission.findFirst({ where: { userId: session.user.id, step: "result" }, orderBy: { createdAt: "desc" }, select: { niveau: true } });
    const nameGuess = account.email.split("@")[0].split(/[._-]/)[0];
    return (
      <main className="w-full space-y-5 p-8">
        <h1 className="text-2xl font-bold">Salut {account.firstName || nameGuess.charAt(0).toUpperCase() + nameGuess.slice(1)} 👋</h1>
        <section className="rounded-[20px] bg-mint p-6 text-mint-ink">
          <p className="font-display text-xl font-bold">{lastDiag ? `Ton workflow est au niveau ${lastDiag.niveau ?? "?"}` : "Fais le diagnostic de ton workflow"}</p>
          <p className="mt-1 text-sm text-mint-muted">
            {lastDiag ? "Retrouve ton résultat, les étapes où progresser, et refais le diagnostic quand tu veux." : "Quelques questions pour savoir où tu en es et quelles étapes confier à Claude."}
          </p>
          <Link href="/podcast/diagnostic" className="mt-4 inline-block rounded-[10px] bg-primary-button px-[22px] py-3 text-[19px] font-bold text-white transition hover:brightness-110">
            {lastDiag ? "Voir mon diagnostic" : "Faire mon diagnostic"}
          </Link>
        </section>
        <section className="rounded-[20px] bg-peach p-6 text-peach-ink">
          <p className="font-display text-xl font-bold">Ce qui t&apos;attend avec l&apos;essai gratuit</p>
          <ul className="mt-2 grid gap-1 text-sm text-peach-muted sm:grid-cols-2">
            {["Script", "Invités", "Tournage", "Montage", "Transcript", "Extraits", "Miniature", "Diffusion et hébergement audio", "Connecteur Claude"].map((m) => (
              <li key={m}>🔒 {m}</li>
            ))}
          </ul>
        </section>
      </main>
    );
  }

  const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(session.user.id) });
  if (!podcast) redirect("/podcast");

  const access = await getUserAccess(session.user.id);
  // La phase "Prod" n'existe que pour les forfaits qui ont Script ou Invités.
  const prodEnabled = hasModuleAccess(access.plan, "script", access.extraModules) || hasModuleAccess(access.plan, "invites", access.extraModules);

  const episodes = await prisma.episode.findMany({
    where: { podcastId: podcast.id },
    include: { _count: { select: EPISODE_COUNTS_SELECT } },
  });

  // Faute de date d'export dédiée, la date de publication d'un épisode
  // validé est sa date de sortie renseignée, ou à défaut la date de la
  // dernière mise à jour (passage en statut EXPORTED via /validate).
  const publishDate = (ep: (typeof episodes)[number]) => ep.releaseDate ?? ep.updatedAt;

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  // "Publié" : épisode diffusé (tout validé et date de sortie atteinte, cf.
  // displayStatus) ou exporté dans naocast sans que tout le reste soit validé
  // (ancien comportement : un export validé comptait comme publié).
  const isPublished = (ep: (typeof episodes)[number]) => {
    return episodeDisplayStatus(ep, ep._count, prodEnabled) === "PUBLISHED";
  };
  const exported = episodes.filter(isPublished);
  const exportedThisMonth = exported.filter((ep) => {
    const d = publishDate(ep);
    return d >= monthStart && d < monthEnd;
  });

  const lastEpisode = exported.sort((a, b) => publishDate(b).getTime() - publishDate(a).getTime())[0] ?? null;

  // Statistiques YouTube (module Diffusion) : vidéos principales des épisodes, et contenus annexes
  // (shorts extraits...) dont les relevés ont une source « RELATED:<vidéo> ».
  const episodeIds = episodes.map((e) => e.id);
  const snapshotRows = await prisma.statSnapshot.findMany({
    where: { episodeId: { in: episodeIds }, OR: [{ source: "YOUTUBE" }, { source: { startsWith: "RELATED:" } }] },
    orderBy: { day: "asc" },
  });
  const mainRows = snapshotRows.filter((s) => s.source === "YOUTUBE");
  const annexRows = snapshotRows.filter((s) => s.source !== "YOUTUBE");
  const relatedContents = await prisma.relatedContent.findMany({ where: { episodeId: { in: episodeIds } }, select: { episodeId: true, views: true } });
  const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));

  // Ce mois-ci : vues gagnées, vidéos principales seules puis avec les annexes.
  const publishedByEpisode = new Map(episodes.map((e) => [e.id, publishDate(e)]));
  const monthViews = viewsGainedSince(mainRows, publishedByEpisode, monthStart);
  const monthViewsAll = add(monthViews, viewsGainedSince(annexRows, publishedByEpisode, monthStart));

  // Totaux : dernier total connu de chaque vidéo principale, additionné, puis avec les annexes.
  const latestViewsByEpisode = new Map<string, number>();
  for (const s of mainRows) latestViewsByEpisode.set(s.episodeId, s.views);
  const totalViews = latestViewsByEpisode.size > 0 ? [...latestViewsByEpisode.values()].reduce((sum, v) => sum + v, 0) : null;
  const totalViewsAll = add(totalViews, relatedContents.length > 0 ? relatedContents.reduce((sum, r) => sum + r.views, 0) : null);

  // Dernier épisode : sa vidéo principale, puis avec ses annexes.
  // Écoutes audio comptées par le flux naocast (null si le podcast n'est pas hébergé par naocast).
  const hosted = !!podcast?.hostingMode;
  const monthPlays = hosted && podcast ? await prisma.audioDownload.count({ where: { episode: { podcastId: podcast.id }, day: { gte: monthStart } } }) : null;
  // Écoutes de chaque épisode à ce jour : celles comptées par naocast, plus celles reprises de l'ancien hébergeur.
  const playsByEpisode = new Map<string, number>();
  if (hosted && podcast) {
    for (const ep of episodes) playsByEpisode.set(ep.id, ep.importedPlays);
    const counted = await prisma.audioDownload.groupBy({ by: ["episodeId"], where: { episode: { podcastId: podcast.id } }, _count: { _all: true } });
    for (const c of counted) playsByEpisode.set(c.episodeId, (playsByEpisode.get(c.episodeId) ?? 0) + c._count._all);
  }
  const totalPlays = hosted ? [...playsByEpisode.values()].reduce((sum, n) => sum + n, 0) : null;
  const lastEpisodePlays = hosted && lastEpisode ? (playsByEpisode.get(lastEpisode.id) ?? 0) : null;
  const lastEpisodeViews = lastEpisode ? (latestViewsByEpisode.get(lastEpisode.id) ?? null) : null;
  const lastRelated = lastEpisode ? relatedContents.filter((r) => r.episodeId === lastEpisode.id) : [];
  const lastEpisodeViewsAll = add(lastEpisodeViews, lastRelated.length > 0 ? lastRelated.reduce((sum, r) => sum + r.views, 0) : null);
  // Totaux avec l'audio : YouTube + annexes + écoutes.
  const monthTotal = add(monthViewsAll, monthPlays);
  const podcastTotal = add(totalViewsAll, totalPlays);
  const lastEpisodeTotal = add(lastEpisodeViewsAll, lastEpisodePlays);
  const fmt = (n: number | null) => (n === null ? "-" : n.toLocaleString("fr-FR"));

  // Épisodes les plus performants : celui qui a le plus de vues 30 jours après sa sortie, et celui qui en a le
  // plus à ce jour. Classés sur les vues de la vidéo principale ; le total ajoute les contenus annexes.
  const today = new Date(`${todayInParis()}T00:00:00Z`);
  const annexByEpisode = new Map<string, Map<string, { day: Date; views: number }[]>>();
  for (const r of annexRows) {
    const series = annexByEpisode.get(r.episodeId) ?? new Map<string, { day: Date; views: number }[]>();
    series.set(r.source, [...(series.get(r.source) ?? []), { day: r.day, views: r.views }]);
    annexByEpisode.set(r.episodeId, series);
  }
  const relatedNowByEpisode = new Map<string, number>();
  for (const r of relatedContents) relatedNowByEpisode.set(r.episodeId, (relatedNowByEpisode.get(r.episodeId) ?? 0) + r.views);
  const card = (ep: (typeof episodes)[number], views: number, total: number, plays: number | null): BestEpisode => ({
    id: ep.id,
    label: episodeLabel(ep),
    videoId: ep.youtubeVideoId,
    views,
    total,
    plays,
  });
  let best30: BestEpisode | null = null;
  let bestAllTime: BestEpisode | null = null;
  for (const ep of episodes) {
    const rows = mainRows.filter((r) => r.episodeId === ep.id);
    if (rows.length === 0) continue;
    const now = latestViewsByEpisode.get(ep.id) ?? 0;
    const plays = hosted ? (playsByEpisode.get(ep.id) ?? 0) : null;
    if (!bestAllTime || now > bestAllTime.views) bestAllTime = card(ep, now, now + (relatedNowByEpisode.get(ep.id) ?? 0) + (plays ?? 0), plays);
    if (!ep.releaseDate) continue;
    const at30 = viewsAtDaysAfter(rows, ep.releaseDate, 30, today);
    if (at30 === null) continue;
    const annexAt30 = [...(annexByEpisode.get(ep.id)?.values() ?? [])].reduce((sum, series) => sum + (viewsAtDaysAfter(series, ep.releaseDate!, 30, today) ?? 0), 0);
    if (!best30 || at30 > best30.views) best30 = card(ep, at30, at30 + annexAt30, null);
  }

  const appPlays = hosted && podcast ? await playsByApp(podcast.id) : [];
  const appPlaysTotal = appPlays.reduce((sum, a) => sum + a.plays, 0);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const upcoming = episodes
    .filter((ep) => !isPublished(ep) && ep.releaseDate && ep.releaseDate >= startOfToday)
    .sort((a, b) => a.releaseDate!.getTime() - b.releaseDate!.getTime());
  const nextEpisode = upcoming[0] ?? null;

  // Checklist de démarrage : chaque étape se coche toute seule d'après ce que l'utilisateur a déjà fait.
  const user = account;
  const firstName = user.email.split("@")[0].split(/[._-]/)[0];
  const greetingName = user.firstName || firstName.charAt(0).toUpperCase() + firstName.slice(1);
  const diagnosticDone = (await prisma.diagnosticSubmission.count({ where: { userId: session.user.id, step: "result" } })) > 0;
  const usage = await getEpisodeUsage(session.user.id);

  // Épisode sur lequel pointent les boutons : le plus récent encore en cours, sinon le plus récent.
  const focusEpisode = episodes.find((ep) => ep.status !== "EXPORTED" && !ep.montageValidatedExternally) ?? episodes[0] ?? null;
  const focusHref = focusEpisode ? episodeHref(focusEpisode) : "/dashboard";
  // Étapes proposées selon les modules du forfait : un ancien compte gratuit n'a ni Script, ni Diffusion, ni connecteur Claude.
  const hasScript = hasModuleAccess(access.plan, "script", access.extraModules);
  const hasDiffusion = hasModuleAccess(access.plan, "diffusion", access.extraModules);
  const hasClaude = hasModuleAccess(access.plan, "mcp", access.extraModules);
  const claudeConnected = hasClaude ? (await prisma.apiToken.count({ where: { userId: session.user.id, revokedAt: null } })) > 0 : false;
  const episodeLink = (module: string) => (focusEpisode ? `/episodes/${focusEpisode.id}/${module}` : "/dashboard");

  const steps: ChecklistStep[] = [
    {
      key: "diagnostic",
      title: "Fais le diagnostic de ton workflow",
      description: "Quelques questions pour savoir où tu en es en post-prod et quelles étapes confier à Claude.",
      done: diagnosticDone,
      cta: { label: "Faire le diagnostic", href: "/podcast/diagnostic" },
    },
    {
      key: "customize",
      title: "Personnalise ton podcast",
      description: "Pochette, générique, jingle, logo : ta bibliothèque de médias, réutilisée sur chaque épisode.",
      done: !!(podcast.coverKey || podcast.introKey || podcast.outroKey || podcast.logoKey),
      cta: { label: "Configurer", href: "/podcast" },
    },
    {
      key: "episode",
      title: "Crée ton premier épisode",
      description: "Un titre, une date de sortie : en deux minutes l'épisode est prêt à avancer.",
      done: episodes.length > 0,
      cta: { label: "Créer mon épisode", createEpisode: true },
    },
    ...(hasScript
      ? [
          {
            key: "script",
            title: "Prépare ton enregistrement",
            description: "Écris ton script, ta trame de questions ou de simples notes, puis valide-le.",
            done: episodes.some((ep) => ep.scriptValidated),
            cta: { label: "Écrire mon script", href: episodeLink("script") },
          } satisfies ChecklistStep,
        ]
      : []),
    {
      key: "montage",
      title: "Fais monter et valide ton épisode",
      description: "Toi, ton monteur, celui de naocast ou Claude : dépose la vidéo finale, relis-la et valide-la.",
      done: episodes.some((ep) => isMontageDone(ep)),
      cta: { label: "Aller au montage", href: episodeLink("montage") },
    },
    {
      key: "hosting",
      title: "Branche ton podcast aux plateformes",
      description: "naocast héberge ton audio pour Spotify, Apple Podcasts et Deezer. Le tuto t'explique quoi faire selon ta situation.",
      done: !!podcast.hostingMode,
      cta: { label: "Voir le tuto", href: "/podcast" },
    },
    ...(hasDiffusion
      ? [
          {
            key: "publish",
            title: "Publie ton premier épisode",
            description: "Dans le module Diffusion de l'épisode : publie-le maintenant ou programme-le.",
            done: episodes.some((ep) => ep.audioPublishedAt),
            cta: { label: "Diffuser", href: episodeLink("diffusion") },
          } satisfies ChecklistStep,
        ]
      : []),
    ...(hasClaude
      ? [
          {
            key: "claude",
            title: "Branche Claude",
            description: "Il connaît ton podcast et t'aide à préparer, rédiger et proposer, à chaque étape.",
            done: claudeConnected,
            cta: { label: "Connecter Claude", href: "/account" },
          } satisfies ChecklistStep,
        ]
      : []),
  ];
  const nextStep = steps.find((st) => !st.done);

  const allStepsDone = !nextStep;

  return (
    <main className="p-8 w-full space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            Salut {greetingName} <span aria-hidden="true">👋</span>
          </h1>
          <p className="text-sm text-text-muted">
            {nextStep ? `Prochaine étape : ${nextStep.title.charAt(0).toLowerCase()}${nextStep.title.slice(1)}.` : `${podcast.title} tourne à plein régime.`}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="text-2xl font-bold text-ink">{episodes.length}</p>
          <p className="text-xs text-text-muted">épisode{episodes.length > 1 ? "s" : ""} au total</p>
        </div>
      </div>

      <PlanStrip
        planLabel={usage.planLabel}
        usageText={
          usage.limit === null
            ? "épisodes illimités"
            : `${usage.used}/${usage.limit} épisode${usage.limit > 1 ? "s" : ""} ${usage.periodLabel}`
        }
        upgradeable={usage.plan === "FREE" || usage.plan === "BASIC"}
      />
      <FeedbackBanner />
      {/* Une fois toutes les étapes cochées ("Podcasteur pro"), la checklist disparaît. */}
      {!allStepsDone && (
        <Checklist steps={steps} />
      )}

      <div className="grid grid-cols-3 gap-4 items-stretch">
        <div className="col-span-2 rounded-xl bg-mint p-6 flex flex-col">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-mint-ink text-white flex items-center justify-center shrink-0">
              <RhythmIcon />
            </div>
            <div>
              <p className="text-sm text-mint-muted">Ton rythme de publication</p>
              <p className="text-3xl font-bold text-mint-ink">
                {exportedThisMonth.length}{" "}
                <span className="text-base font-medium">
                  épisode{exportedThisMonth.length > 1 ? "s" : ""} ce mois-ci
                </span>
              </p>
            </div>
          </div>
          <div className="mt-6 pt-4 border-t border-mint-ink/10 flex flex-1 flex-col justify-between gap-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <HoverTip text="YouTube">
                <p className={`text-lg font-bold ${monthViews === null ? "text-mint-ink/40" : "text-mint-ink"}`}>{fmt(monthViews)}</p>
                <p className="text-xs text-mint-muted">Vues ce mois-ci{monthViews === null ? " · Connecte ta chaîne dans Mon podcast" : ""}</p>
              </HoverTip>
              <HoverTip text="YouTube + annexes + audio">
                <p className={`text-lg font-bold ${monthTotal === null ? "text-mint-ink/40" : "text-mint-ink"}`}>{fmt(monthTotal)}</p>
                <p className="text-xs text-mint-muted">Total ce mois-ci</p>
              </HoverTip>
              <HoverTip text="Audio">
                <p className={`text-lg font-bold ${monthPlays === null ? "text-mint-ink/40" : "text-mint-ink"}`}>{fmt(monthPlays)}</p>
                <p className="text-xs text-mint-muted">Écoutes ce mois-ci{monthPlays === null ? ` · ${STATS_UNAVAILABLE}` : ""}</p>
              </HoverTip>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <HoverTip text="YouTube">
                <p className={`text-lg font-bold ${totalViews === null ? "text-mint-ink/40" : "text-mint-ink"}`}>{fmt(totalViews)}</p>
                <p className="text-xs text-mint-muted">Vues du podcast</p>
              </HoverTip>
              <HoverTip text="YouTube + annexes + audio">
                <p className={`text-lg font-bold ${podcastTotal === null ? "text-mint-ink/40" : "text-mint-ink"}`}>{fmt(podcastTotal)}</p>
                <p className="text-xs text-mint-muted">Total du podcast</p>
              </HoverTip>
            </div>
          </div>
        </div>

        {lastEpisode ? (
          <Link
            href={episodeHref(lastEpisode)}
            className="col-span-1 rounded-xl bg-peach p-6 flex flex-col hover:brightness-95 transition"
          >
            <p className="text-sm text-peach-muted mb-2">Ton dernier épisode</p>
            {lastEpisode.youtubeVideoId && (
              // eslint-disable-next-line @next/next/no-img-element -- miniature YouTube servie par i.ytimg.com
              <img
                src={`https://i.ytimg.com/vi/${lastEpisode.youtubeVideoId}/mqdefault.jpg`}
                alt=""
                className="mb-3 aspect-video w-full rounded-md border border-peach-ink/10 object-cover"
              />
            )}
            <div>
              <p className="font-semibold text-peach-ink">{episodeLabel(lastEpisode)}</p>
              <HoverTip text="YouTube"><p className="text-sm text-peach-muted mt-3">Vues : {fmt(lastEpisodeViews)}</p></HoverTip>
              <HoverTip text="Audio"><p className="text-sm text-peach-muted">Écoutes : {lastEpisodePlays === null ? STATS_UNAVAILABLE : fmt(lastEpisodePlays)}</p></HoverTip>
              <HoverTip text="YouTube + annexes + audio"><p className="text-sm text-peach-muted">Total : {fmt(lastEpisodeTotal)}</p></HoverTip>
            </div>
          </Link>
        ) : (
          <div className="col-span-1 rounded-xl bg-peach p-6 flex flex-col">
            <p className="text-sm text-peach-muted mb-2">Ton dernier épisode</p>
            <p className="text-sm text-peach-muted">Aucun épisode publié pour le moment.</p>
          </div>
        )}
      </div>

      {nextEpisode ? (
        <Link
          href={episodeHref(nextEpisode)}
          className="rounded-xl bg-butter p-5 flex items-center justify-between gap-4 flex-wrap hover:brightness-95 transition"
        >
          <div>
            <p className="text-sm text-butter-ink/70 mb-1">Ta prochaine sortie</p>
            <p className="font-semibold text-butter-ink">{episodeLabel(nextEpisode)}</p>
            <p className="text-sm text-butter-ink/70">
              Sortie le {nextEpisode.releaseDate!.toLocaleDateString("fr-FR")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-pill bg-primary-button text-white text-sm font-bold px-4 py-1.5 whitespace-nowrap">
              {daysUntilLabel(daysUntil(nextEpisode.releaseDate!))}
            </span>
            <span className="rounded-pill bg-butter-ink text-white text-xs font-semibold px-3.5 py-1.5 whitespace-nowrap">
              {statusLabel(episodeDisplayStatus(nextEpisode, nextEpisode._count, prodEnabled))}
            </span>
          </div>
        </Link>
      ) : (
        <div className="rounded-xl bg-butter p-5 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <p className="text-sm text-butter-ink/70 mb-1">Ta prochaine sortie</p>
            <p className="text-sm text-butter-ink/70">
              Aucune sortie planifiée. Renseigne une date de sortie sur un épisode en cours pour la voir apparaître
              ici.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BestEpisodeCard
          title="Ton épisode le plus performant J+30"
          empty="Disponible dès qu'un épisode aura 30 jours de relevés après sa sortie."
          best={best30}
        />
        <BestEpisodeCard title="Ton épisode le plus performant all time" empty="Aucune statistique YouTube pour le moment." best={bestAllTime} />
      </div>

      {hosted && appPlaysTotal > 0 && (
        <div className="rounded-xl bg-mint p-6">
          <p className="text-sm text-mint-muted">Écoutes par application</p>
          <p className="mb-4 text-xs text-mint-muted">Depuis que ton podcast est hébergé par naocast. Spotify télécharge chaque épisode une fois pour tous ses auditeurs : son chiffre exact est dans Spotify for Creators.</p>
          <ul className="space-y-2">
            {appPlays.map((a) => {
              const pct = Math.round((a.plays / appPlaysTotal) * 100);
              return (
                <li key={a.app} className="flex items-center gap-3 text-sm text-mint-ink">
                  <span className="w-44 shrink-0 truncate">{a.app}</span>
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/60">
                    <span className="block h-full rounded-full bg-mint-ink" style={{ width: `${Math.max(pct, 2)}%` }} />
                  </span>
                  <span className="w-24 shrink-0 text-right font-semibold">{a.plays.toLocaleString("fr-FR")} · {pct} %</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </main>
  );
}
