import { prisma } from "@/lib/db";
import { deleteObject } from "@/lib/storage";
import { episodeLabel } from "@/lib/episode";
import { getStorageReport, invalidateStorageReport, isUselessFile } from "@/lib/storageStats";
import { purgeEpisodeRushes } from "@/lib/pipeline/cleanup";

// Page « Gérer mon stockage » : ce que l'utilisateur occupe, épisode par épisode, et ce qu'il peut supprimer sans rien casser.
// Règles : l'audio d'un épisode n'est jamais supprimable ici (c'est le fichier de son flux) ; les rushs ne se suppriment que
// quand le montage est validé ; la vidéo finale seulement quand l'audio existe.

export interface EpisodeStorage {
  id: string;
  label: string;
  bytes: number;
  rushes: { bytes: number; files: number; deletable: boolean };
  finalVideo: { bytes: number; deletable: boolean } | null;
  audio: { bytes: number } | null;
  previews: { bytes: number };
  other: { bytes: number };
}

export interface StorageOverview {
  usedBytes: number;
  reclaimableBytes: number; // fichiers devenus inutiles (rushs d'un montage validé, aperçus, fichiers non référencés)
  podcastBytes: number; // pochette, génériques, médias du podcast : à gérer dans Mon podcast
  episodes: EpisodeStorage[];
}

export async function getStorageOverview(userId: string): Promise<StorageOverview> {
  invalidateStorageReport();
  const report = await getStorageReport();
  const storage = report.byUser.get(userId);
  const list = storage?.list ?? [];

  const episodes = await prisma.episode.findMany({
    where: { podcast: { userId } },
    select: { id: true, title: true, season: true, episodeNumber: true, status: true, montageValidatedExternally: true },
  });
  const assets = episodes.length
    ? await prisma.exportAsset.findMany({ where: { episodeId: { in: episodes.map((e) => e.id) } }, select: { episodeId: true, type: true, storageKey: true } })
    : [];
  const videoKeys = new Set(assets.filter((a) => a.type === "VIDEO").map((a) => a.storageKey));
  const audioKeys = new Set(assets.filter((a) => a.type === "AUDIO").map((a) => a.storageKey));
  const episodesWithAudio = new Set(assets.filter((a) => a.type === "AUDIO").map((a) => a.episodeId));

  const byEpisode = new Map<string, EpisodeStorage>();
  let podcastBytes = 0;
  for (const f of list) {
    if (!f.episodeId) {
      podcastBytes += f.size;
      continue;
    }
    const ep = episodes.find((e) => e.id === f.episodeId);
    if (!ep) continue;
    const entry =
      byEpisode.get(ep.id) ??
      ({
        id: ep.id,
        label: episodeLabel(ep),
        bytes: 0,
        rushes: { bytes: 0, files: 0, deletable: ep.montageValidatedExternally || ep.status === "EXPORTED" },
        finalVideo: null,
        audio: null,
        previews: { bytes: 0 },
        other: { bytes: 0 },
      } satisfies EpisodeStorage);
    entry.bytes += f.size;
    if (videoKeys.has(f.key) || f.kind === "render-final") {
      entry.finalVideo = { bytes: (entry.finalVideo?.bytes ?? 0) + f.size, deletable: episodesWithAudio.has(ep.id) };
    } else if (audioKeys.has(f.key) || f.kind === "render-audio") {
      entry.audio = { bytes: (entry.audio?.bytes ?? 0) + f.size };
    } else if (f.kind === "rush" || f.kind === "rush-preview") {
      entry.rushes.bytes += f.size;
      entry.rushes.files += 1;
    } else if (f.kind === "render-preview") {
      entry.previews.bytes += f.size;
    } else {
      entry.other.bytes += f.size;
    }
    byEpisode.set(ep.id, entry);
  }

  return {
    usedBytes: storage?.bytes ?? 0,
    reclaimableBytes: storage?.reclaimableBytes ?? 0,
    podcastBytes,
    episodes: [...byEpisode.values()].sort((a, b) => b.bytes - a.bytes),
  };
}

async function ownedEpisode(userId: string, episodeId: string) {
  return prisma.episode.findFirst({
    where: { id: episodeId, podcast: { userId } },
    select: { id: true, status: true, montageValidatedExternally: true },
  });
}

export class StorageActionError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

// Supprime tout ce qui est devenu inutile : la liste est recalculée ici à partir du contenu réel du bucket,
// jamais fournie par le navigateur.
export async function freeUselessFiles(userId: string): Promise<{ deletedFiles: number; freedBytes: number }> {
  invalidateStorageReport();
  const report = await getStorageReport();
  const useless = (report.byUser.get(userId)?.list ?? []).filter(isUselessFile);
  if (useless.length === 0) return { deletedFiles: 0, freedBytes: 0 };

  const staleEpisodes = new Set(useless.filter((f) => f.state === "stale" && f.kind.startsWith("rush") && f.episodeId).map((f) => f.episodeId as string));
  for (const episodeId of staleEpisodes) await purgeEpisodeRushes(episodeId);

  let freedBytes = 0;
  for (const f of useless) {
    await deleteObject(f.key).catch(() => {});
    freedBytes += f.size;
  }
  invalidateStorageReport();
  return { deletedFiles: useless.length, freedBytes };
}

// Rushs d'un épisode dont le montage est validé.
export async function deleteEpisodeRushes(userId: string, episodeId: string): Promise<void> {
  const episode = await ownedEpisode(userId, episodeId);
  if (!episode) throw new StorageActionError("Épisode introuvable.", 404);
  if (!episode.montageValidatedExternally && episode.status !== "EXPORTED") {
    throw new StorageActionError("Les rushs servent encore tant que le montage n'est pas validé : valide d'abord le montage de cet épisode.");
  }
  await purgeEpisodeRushes(episodeId);
  invalidateStorageReport();
}

// Vidéo finale d'un épisode : on garde l'audio (le fichier du flux), on supprime la vidéo.
export async function deleteFinalVideo(userId: string, episodeId: string): Promise<void> {
  const episode = await ownedEpisode(userId, episodeId);
  if (!episode) throw new StorageActionError("Épisode introuvable.", 404);
  const assets = await prisma.exportAsset.findMany({ where: { episodeId } });
  if (!assets.some((a) => a.type === "AUDIO")) {
    throw new StorageActionError("L'audio de cet épisode n'est pas encore prêt : garde la vidéo, elle sert à l'extraire.");
  }
  const videos = assets.filter((a) => a.type === "VIDEO");
  for (const v of videos) await deleteObject(v.storageKey).catch(() => {});
  await prisma.exportAsset.deleteMany({ where: { episodeId, type: "VIDEO" } });
  invalidateStorageReport();
}
