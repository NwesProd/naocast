import "dotenv/config";
import { prisma } from "@/lib/db";
import { runJob } from "@/worker/pipeline";
import { snapshotYoutubeStats } from "@/lib/diffusionStats";
import { todayInParis } from "@/lib/moduleProgress";

// Worker minimal : interroge la table ProcessingJob toutes les POLL_INTERVAL_MS
// et exécute le prochain job PENDING le plus ancien, épisode par épisode, dans
// l'ordre de `sequence`. Choix volontaire pour l'MVP : pas de file d'attente
// externe (Redis/BullMQ), une table Postgres suffit à ce stade et évite une
// dépendance d'infra de plus. À lancer via `npm run worker`.

const POLL_INTERVAL_MS = 3000;

// La connexion Postgres de ce process (longue durée, contrairement aux
// requêtes web ponctuelles) peut occasionnellement se faire fermer côté
// serveur entre deux requêtes (constaté en dev : erreur Prisma P1017
// "Server has closed the connection", même sur une requête quasi
// instantanée), une nouvelle tentative repart sur une connexion fraîche du
// pool plutôt que de faire échouer à tort la mise à jour de statut d'un job.
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw lastErr;
}

async function tick(): Promise<boolean> {
  // Parcourt TOUS les jobs PENDING (pas juste le premier) : un épisode bloqué
  // (ex. un job FAILED laissé en place, avec des PENDING derrière lui dans la
  // séquence) ne doit pas empêcher de traiter les jobs des autres épisodes,
  // sinon un seul épisode en échec suffit à geler le worker pour tout le monde.
  const pendingJobs = await prisma.processingJob.findMany({
    where: { status: "PENDING" },
    orderBy: [{ episodeId: "asc" }, { sequence: "asc" }],
  });

  let job: (typeof pendingJobs)[number] | null = null;
  for (const candidate of pendingJobs) {
    const blockingJob = await prisma.processingJob.findFirst({
      // Seuls les jobs en attente ou en cours précédents bloquent la file de l'épisode : un job échoué (ex. limite
      // du fournisseur de transcription) ne doit pas empêcher de relancer, sinon la nouvelle demande resterait
      // « en attente » pour toujours derrière lui.
      where: { episodeId: candidate.episodeId, sequence: { lt: candidate.sequence }, status: { in: ["PENDING", "RUNNING"] } },
    });
    if (!blockingJob) {
      job = candidate;
      break;
    }
  }
  if (!job) return false;

  // Seule l'extraction de l'audio de l'épisode final fait avancer le statut de l'épisode
  // (PROCESSING pendant le job, "à relire" une fois terminé). La transcription tourne
  // "à côté" et ne doit jamais le modifier.
  const affectsEpisodeStatus = job.type === "EXPORT_AUDIO";

  await withRetry(() =>
    prisma.processingJob.update({
      where: { id: job.id },
      data: { status: "RUNNING", startedAt: new Date() },
    })
  );
  if (affectsEpisodeStatus) {
    await withRetry(() => prisma.episode.update({ where: { id: job.episodeId }, data: { status: "PROCESSING" } }));
  }

  console.log(`[worker] ${job.type} - épisode ${job.episodeId}`);
  try {
    await runJob(job);
    await withRetry(() =>
      prisma.processingJob.update({
        where: { id: job.id },
        data: { status: "DONE", finishedAt: new Date() },
      })
    );
    if (affectsEpisodeStatus) {
      await withRetry(() => prisma.episode.update({ where: { id: job.episodeId }, data: { status: "READY_FOR_REVIEW" } }));
    }
  } catch (err) {
    console.error(`[worker] échec ${job.type} - épisode ${job.episodeId}:`, err);
    await withRetry(() =>
      prisma.processingJob.update({
        where: { id: job.id },
        data: { status: "FAILED", finishedAt: new Date(), errorMessage: (err as Error).message },
      })
    );
    if (affectsEpisodeStatus) {
      await withRetry(() => prisma.episode.update({ where: { id: job.episodeId }, data: { status: "FAILED" } }));
    }
  }
  return true;
}

// Relevé quotidien des statistiques YouTube des épisodes (module Diffusion) : une fois par jour (heure
// de Paris), et au démarrage du worker. Rejouer le même jour met seulement le chiffre à jour. Un échec
// (clé absente, quota) ne doit jamais perturber le traitement des jobs.
let lastStatsDay = "";
async function dailyStatsTick(): Promise<void> {
  const today = todayInParis();
  if (today === lastStatsDay) return;
  lastStatsDay = today;
  if (!process.env.YOUTUBE_API_KEY) return;
  try {
    const episodes = await prisma.episode.findMany({ where: { OR: [{ youtubeVideoId: { not: null } }, { relatedContents: { some: {} } }] }, select: { id: true, youtubeVideoId: true } });
    const written = await snapshotYoutubeStats(episodes);
    console.log(`[worker] statistiques YouTube relevées pour ${written} épisode(s)`);
  } catch (err) {
    console.warn("[worker] relevé des statistiques YouTube échoué:", (err as Error).message);
  }
}

// Au démarrage, un job « en cours » est forcément orphelin (le worker précédent a été arrêté, ex. redéploiement,
// pendant qu'il tournait) : sans ce nettoyage il resterait « en cours » pour toujours, l'utilisateur attendrait
// indéfiniment et les jobs suivants de l'épisode seraient bloqués. On le marque échoué pour qu'il puisse relancer.
async function failOrphanedJobs(): Promise<void> {
  const orphans = await prisma.processingJob.findMany({ where: { status: "RUNNING" } });
  for (const job of orphans) {
    await prisma.processingJob.update({
      where: { id: job.id },
      data: { status: "FAILED", finishedAt: new Date(), errorMessage: "Le traitement a été interrompu par une mise à jour du serveur. Relance-le." },
    });
    if (job.type === "EXPORT_AUDIO") {
      await prisma.episode.updateMany({ where: { id: job.episodeId, status: "PROCESSING" }, data: { status: "FAILED" } });
    }
    console.warn(`[worker] job orphelin ${job.type} (épisode ${job.episodeId}) marqué échoué après un redémarrage`);
  }
}

async function loop() {
  console.log("[worker] démarré, en écoute des jobs...");
  await withRetry(failOrphanedJobs).catch((err) => console.error("[worker] nettoyage des jobs orphelins impossible:", err));
  for (;;) {
    // Filet de sécurité : si tick() lève malgré les tentatives de withRetry
    // (ex. les 3 essais de la mise à jour "FAILED" échouent tous), le worker
    // ne doit pas planter silencieusement (promesse rejetée non gérée) et
    // arrêter tout traitement pour tous les épisodes, il boucle et retente.
    let didWork = false;
    await dailyStatsTick();
    try {
      didWork = await tick();
    } catch (err) {
      console.error("[worker] tick() a échoué, nouvelle tentative au prochain cycle:", err);
    }
    await new Promise((r) => setTimeout(r, didWork ? 250 : POLL_INTERVAL_MS));
  }
}

loop();
