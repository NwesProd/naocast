import { prisma } from "@/lib/db";

// Plusieurs podcasts par compte (forfaits avec multi-podcast) : tout ce qui travaille sur « le podcast de l'utilisateur »
// travaille sur son podcast actif, celui choisi dans le sélecteur en haut de la barre latérale (User.activePodcastId).
// Sans choix valide (jamais choisi, podcast supprimé), c'est le premier podcast créé.

export async function activePodcastId(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { activePodcastId: true } });
  if (user?.activePodcastId) {
    const owned = await prisma.podcast.findFirst({ where: { id: user.activePodcastId, userId }, select: { id: true } });
    if (owned) return owned.id;
  }
  const first = await prisma.podcast.findFirst({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return first?.id ?? null;
}

// Filtre à passer à findFirst : le podcast actif de l'utilisateur (aucun résultat s'il n'en a pas).
export async function activePodcastWhere(userId: string): Promise<{ id: string; userId: string }> {
  return { userId, id: (await activePodcastId(userId)) ?? "none" };
}

export async function listPodcasts(userId: string) {
  return prisma.podcast.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, coverKey: true } });
}

export async function setActivePodcast(userId: string, podcastId: string): Promise<boolean> {
  const owned = await prisma.podcast.findFirst({ where: { id: podcastId, userId }, select: { id: true } });
  if (!owned) return false;
  await prisma.user.update({ where: { id: userId }, data: { activePodcastId: podcastId } });
  return true;
}
