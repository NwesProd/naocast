import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import { todayInParis } from "@/lib/moduleProgress";

// Comptage des écoutes : un téléchargement du fichier audio par une application d'écoute compte une fois par
// auditeur (empreinte anonyme adresse IP + application) et par jour. Les robots et les simples vérifications
// (requêtes HEAD) sont ignorés.
const BOT = /bot|crawl|spider|slurp|curl|wget|python|node-fetch|go-http|java\/|okhttp\/[0-9.]+$|feedvalidator|castfeedvalidator|monitor|preview|headless|libwww|axios|undici/i;

export async function recordDownload(episodeId: string, req: Request): Promise<void> {
  if (req.method === "HEAD") return;
  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOT.test(ua)) return;
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const visitorHash = createHash("sha256").update(`${ip}|${ua}|${process.env.AUTH_SECRET ?? "naocast"}`).digest("hex").slice(0, 32);
  try {
    await prisma.audioDownload.createMany({
      data: [{ episodeId, day: new Date(todayInParis()), visitorHash, userAgent: ua.slice(0, 200) }],
      skipDuplicates: true,
    });
  } catch {
    // Le comptage ne doit jamais empêcher l'écoute.
  }
}

// Écoutes d'un épisode : total (écoutes comptées chez l'ancien hébergeur comprises) et 30 derniers jours.
export async function episodePlays(episodeId: string): Promise<{ total: number; last30: number; imported: number }> {
  const since = new Date(todayInParis());
  since.setUTCDate(since.getUTCDate() - 30);
  const [counted, last30, episode] = await Promise.all([
    prisma.audioDownload.count({ where: { episodeId } }),
    prisma.audioDownload.count({ where: { episodeId, day: { gte: since } } }),
    prisma.episode.findUnique({ where: { id: episodeId }, select: { importedPlays: true } }),
  ]);
  const imported = episode?.importedPlays ?? 0;
  return { total: counted + imported, last30, imported };
}

// Application d'écoute déduite du texte « user-agent » envoyé au téléchargement. L'ordre compte : les
// applications connues d'abord, puis les lecteurs génériques d'Apple, puis les navigateurs.
const APPS: [string, RegExp][] = [
  ["Spotify", /spotify/i],
  ["Apple Podcasts", /apple ?podcasts|podcasts\/[0-9]|itunes|itms/i],
  ["Deezer", /deezer/i],
  ["Overcast", /overcast/i],
  ["Pocket Casts", /pocket ?casts/i],
  ["Podcast Addict", /podcast ?addict/i],
  ["Castbox", /castbox/i],
  ["YouTube Music", /youtube|youtubemusic|com\.google\.android\.apps\.youtube/i],
  ["Amazon Music", /amazon ?music|alexa/i],
  ["Podimo", /podimo/i],
  ["Castro", /castro/i],
  ["Player FM", /player ?fm/i],
  ["AntennaPod", /antennapod/i],
  ["Fountain", /fountain/i],
  ["Goodpods", /goodpods/i],
  ["TuneIn", /tunein/i],
  ["iHeart", /iheart/i],
  ["Podcast Republic", /podcast ?republic/i],
  ["Lecteur Apple (iPhone, Mac)", /applecoremedia|cfnetwork|darwin/i],
  ["Navigateur web", /mozilla|chrome|safari|firefox|edge/i],
];

export function listeningApp(userAgent: string | null): string {
  const ua = userAgent ?? "";
  for (const [name, re] of APPS) if (re.test(ua)) return name;
  return "Autres";
}

// Écoutes comptées par application d'écoute (les écoutes reprises de l'ancien hébergeur n'ont pas ce détail).
export async function playsByApp(podcastId: string): Promise<{ app: string; plays: number }[]> {
  const rows = await prisma.audioDownload.groupBy({
    by: ["userAgent"],
    where: { episode: { podcastId } },
    _count: { _all: true },
  });
  const totals = new Map<string, number>();
  for (const r of rows) {
    const app = listeningApp(r.userAgent);
    totals.set(app, (totals.get(app) ?? 0) + r._count._all);
  }
  return [...totals.entries()]
    .map(([app, plays]) => ({ app, plays }))
    .sort((a, b) => (a.app === "Autres" ? 1 : b.app === "Autres" ? -1 : b.plays - a.plays));
}
