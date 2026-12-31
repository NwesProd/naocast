import { activePodcastId, activePodcastWhere, listPodcasts, setActivePodcast } from "@/lib/podcastScope";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { groupBySpeaker } from "@/lib/transcriptGrouping";
import { episodeDisplayStatus, EPISODE_COUNTS_SELECT, isMontageDone, todayInParis } from "@/lib/moduleProgress";
import { normalizeTags } from "@/lib/guestRelevance";
import { deleteObject, getObjectBuffer, getSignedDownloadUrl, getSignedUploadUrl, listAllObjects, putObject, storageMode } from "@/lib/storage";
import { randomUUID } from "crypto";
import { registerFinalVideo } from "@/lib/finalDelivery";
import { optimizeCover } from "@/lib/image";
import { assertStorageAvailable, StorageQuotaError } from "@/lib/storageQuota";
import { assertCanCreateEpisode, PlanLimitError } from "@/lib/entitlements";
import { missingHostingFields } from "@/lib/rss";
import sharp from "sharp";
import { formatShootTime } from "@/lib/shootMarkers";
import { scriptToHtml, scriptToPlainText } from "@/lib/scriptText";
import { extractDocumentText } from "@/lib/documentText";
import { hasModuleAccess, PLAN_LABELS, type ModuleKey } from "@/lib/plan";
import { Prisma, type Plan } from "@/app/generated/prisma/client";

// Serveur MCP "Connecteur Claude" : permet à un podcasteur de brancher son Claude
// sur son compte naocast (clé personnelle, cf. lib/apiTokens.ts). Chaque outil est
// lié à l'utilisateur authentifié et ne voit que SES épisodes, jamais ceux d'un
// autre compte. Les écritures sont volontairement limitées (script, invités, mots clés,
// description, fichiers, création d'épisode, publication audio) : ni suppression, ni validation
// du montage, ni lancement de traitement. La publication audio rend l'épisode public : Claude doit
// demander l'accord de l'utilisateur avant (cf. schedule_episode_audio).

export interface McpUser {
  userId: string;
  plan: Plan;
  extraModules: string[];
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
const json = (value: unknown): ToolResult => ok(JSON.stringify(value, null, 2));

function formatTime(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h > 0 ? `${h}:${String(m).padStart(2, "0")}` : String(m)}:${String(s).padStart(2, "0")}`;
}

async function ownedEpisode(userId: string, episodeId: string) {
  const episode = await prisma.episode.findUnique({ where: { id: episodeId }, include: { podcast: { select: { userId: true, title: true } } } });
  if (!episode || episode.podcast.userId !== userId) return null;
  return episode;
}

// Nom affiché de chaque locuteur ("Locuteur 1" quand l'utilisateur ne l'a pas nommé).
async function speakerNames(episodeId: string): Promise<Map<string, string>> {
  const speakers = await prisma.episodeSpeaker.findMany({ where: { episodeId }, orderBy: { label: "asc" } });
  return new Map(speakers.map((s, i) => [s.label, s.displayName || `Locuteur ${i + 1}`]));
}

export function createNaocastMcpServer(user: McpUser): McpServer {
  const server = new McpServer({ name: "naocast", version: "1.0.0" });

  const prodEnabled = hasModuleAccess(user.plan, "script", user.extraModules) || hasModuleAccess(user.plan, "invites", user.extraModules);

  const locked = (module: ModuleKey, label: string): ToolResult | null =>
    hasModuleAccess(user.plan, module, user.extraModules) ? null : fail(`Le module « ${label} » n'est pas inclus dans ton forfait (${PLAN_LABELS[user.plan]}).`);

  // Plusieurs podcasts par compte (forfaits infinity et lifetime) : tous les outils travaillent sur le podcast actif,
  // celui affiché dans naocast. Ces deux outils permettent de le voir et d'en changer.
  server.registerTool(
    "list_podcasts",
    {
      title: "Mes podcasts",
      description: "Liste les podcasts du compte et indique lequel est actif. Tous les autres outils (épisodes, invités, podcast...) travaillent sur le podcast actif ; change-le avec set_active_podcast.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const [list, activeId] = await Promise.all([listPodcasts(user.userId), activePodcastId(user.userId)]);
      return json(list.map((p) => ({ id: p.id, title: p.title, active: p.id === activeId })));
    }
  );

  server.registerTool(
    "set_active_podcast",
    {
      title: "Changer de podcast actif",
      description: "Choisit le podcast sur lequel travaillent les autres outils (le même choix que le sélecteur en haut de la barre latérale de naocast). Identifiant à prendre dans list_podcasts.",
      inputSchema: { podcastId: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ podcastId }) => {
      const changed = await setActivePodcast(user.userId, podcastId);
      if (!changed) return fail("Podcast introuvable : prends un identifiant de list_podcasts.");
      return ok("Podcast actif changé.");
    }
  );

  server.registerTool(
    "get_podcast",
    {
      title: "Mon podcast",
      description: "Informations sur le podcast de l'utilisateur : titre, positionnement (ADN), bible éditoriale et documents joints à la bible (texte extrait). À lire avant d'écrire du contenu pour garder le ton du podcast.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(user.userId) });
      if (!podcast) return fail("Aucun podcast configuré sur ce compte.");
      const files = (podcast.referenceFiles as { key: string; filename: string; text?: string | null }[] | null) ?? [];
      const documents = await Promise.all(
        files.map(async (f) => ({
          filename: f.filename,
          // Texte absent ou vide (document ajouté avant l'extraction, ou extraction ratée à l'envoi) : on le relit à la demande.
          text: f.text || (await getObjectBuffer(f.key).then((b) => extractDocumentText(b, f.filename)).catch(() => null)),
        }))
      );
      return json({
        title: podcast.title,
        dna: podcast.dna,
        bible: scriptToPlainText(podcast.bible),
        documents: documents.map((d) => (d.text ? d : { ...d, note: "Texte illisible (PDF scanné ou protégé, fichier abîmé) : demande à l'utilisateur de le coller dans la bible ou de fournir une version texte." })),
      });
    }
  );

  server.registerTool(
    "list_episodes",
    {
      title: "Liste des épisodes",
      description: "Liste les épisodes du podcast (plus récent d'abord) avec leur identifiant, titre, saison/numéro, statut, date de sortie et la présence d'un transcript.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(user.userId), select: { id: true } });
      if (!podcast) return fail("Aucun podcast configuré sur ce compte.");
      const episodes = await prisma.episode.findMany({
        where: { podcastId: podcast.id },
        orderBy: [{ season: { sort: "desc", nulls: "last" } }, { episodeNumber: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        include: { _count: { select: EPISODE_COUNTS_SELECT } },
      });
      return json(
        episodes.map((e) => ({
          id: e.id,
          title: e.title,
          season: e.season,
          episodeNumber: e.episodeNumber,
          status: episodeDisplayStatus(e, e._count, prodEnabled),
          releaseDate: e.releaseDate ? e.releaseDate.toISOString().slice(0, 10) : null,
          shootDate: e.shootAt ? e.shootAt.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : null,
          shootPlace: e.shootPlace,
          hasTranscript: e._count.transcriptSegments > 0,
        }))
      );
    }
  );

  server.registerTool(
    "create_episode",
    {
      title: "Créer un épisode",
      description:
        "Crée un nouvel épisode (brouillon) dans le podcast actif. Tout est optionnel : titre, saison, numéro et date de sortie (AAAA-MM-JJ) se complètent ensuite dans naocast. Renvoie l'identifiant de l'épisode pour les autres outils. Refusé si le forfait limite le nombre d'épisodes et qu'il est atteint.",
      inputSchema: {
        title: z.string().trim().max(300).optional(),
        season: z.number().int().positive().optional(),
        episodeNumber: z.number().int().positive().optional(),
        releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("AAAA-MM-JJ"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ title, season, episodeNumber, releaseDate }) => {
      const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(user.userId) });
      if (!podcast) return fail("Aucun podcast configuré sur ce compte.");
      try {
        await assertCanCreateEpisode(user.userId);
      } catch (err) {
        if (err instanceof PlanLimitError) return fail(err.message);
        throw err;
      }
      const date = releaseDate ? new Date(`${releaseDate}T00:00:00Z`) : undefined;
      if (date && Number.isNaN(date.getTime())) return fail("Date de sortie invalide : AAAA-MM-JJ.");
      const episode = await prisma.episode.create({
        data: { podcastId: podcast.id, ...(title ? { title } : {}), ...(season ? { season } : {}), ...(episodeNumber ? { episodeNumber } : {}), ...(date ? { releaseDate: date } : {}) },
      });
      return json({ id: episode.id, podcast: podcast.title, title: episode.title, season: episode.season, episodeNumber: episode.episodeNumber, releaseDate: releaseDate ?? null });
    }
  );

  server.registerTool(
    "mark_episodes_published",
    {
      title: "Marquer des épisodes comme publiés",
      description:
        "Pour l'historique : marque comme publiés des épisodes déjà sortis en dehors de naocast (montage fait ailleurs). Uniquement pour des épisodes dont la date de sortie est passée (ou aujourd'hui) et sans montage en cours. Ne publie rien sur les plateformes, ne touche pas au flux RSS et ne supprime aucun fichier. À n'utiliser qu'après confirmation de l'utilisateur.",
      inputSchema: { episodeIds: z.array(z.string()).min(1).max(100).describe("Identifiants des épisodes (voir list_episodes)") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ episodeIds }) => {
      const today = todayInParis();
      const results: { id: string; title: string | null; result: string }[] = [];
      for (const id of [...new Set(episodeIds)]) {
        const episode = await ownedEpisode(user.userId, id);
        if (!episode) {
          results.push({ id, title: null, result: "ignoré : épisode introuvable" });
          continue;
        }
        const push = (result: string) => results.push({ id, title: episode.title, result });
        if (isMontageDone(episode)) push(episode.releaseDate && episode.releaseDate.toISOString().slice(0, 10) <= today ? "déjà publié" : "montage déjà validé");
        else if (!episode.releaseDate) push("ignoré : pas de date de sortie");
        else if (episode.releaseDate.toISOString().slice(0, 10) > today) push("ignoré : date de sortie à venir");
        else if (episode.status !== "DRAFT") push("ignoré : un montage est en cours dans naocast");
        else {
          await prisma.episode.update({ where: { id }, data: { montageValidatedExternally: true } });
          push("marqué comme publié");
        }
      }
      return json(results);
    }
  );

  server.registerTool(
    "get_episode",
    {
      title: "Détail d'un épisode",
      description: "Détail d'un épisode : informations, date, mode et lieu du tournage, script (brouillon et idées d'angles), invités, locuteurs et validations. Le transcript se lit avec get_transcript.",
      inputSchema: { episodeId: z.string().describe("Identifiant de l'épisode (voir list_episodes)") },
      annotations: { readOnlyHint: true },
    },
    async ({ episodeId }) => {
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const guests = await prisma.episodeGuest.findMany({ where: { episodeId }, include: { guest: true }, orderBy: { order: "asc" } });
      const names = await speakerNames(episodeId);
      const [transcriptSegments, rushes] = await Promise.all([
        prisma.transcriptSegment.count({ where: { episodeId } }),
        prisma.rushSource.count({ where: { episodeId } }),
      ]);
      const count = transcriptSegments;
      const shootMarkers = await prisma.shootMarker.findMany({ where: { episodeId }, orderBy: { atMs: "asc" } });
      return json({
        id: episode.id,
        podcast: episode.podcast.title,
        title: episode.title,
        season: episode.season,
        episodeNumber: episode.episodeNumber,
        releaseDate: episode.releaseDate ? episode.releaseDate.toISOString().slice(0, 10) : null,
        status: episodeDisplayStatus(episode, { transcriptSegments, rushes, episodeGuests: guests.length }, prodEnabled),
        script: { draft: scriptToPlainText(episode.scriptDraft), angleIdeas: episode.scriptAngleIdeas, validated: episode.scriptValidated },
        guests: guests.map((g) => ({ id: g.guest.id, name: g.guest.name, media: g.guest.mediaName, tags: g.guest.tags, socialLinks: g.guest.socialLinks })),
        speakers: [...names.values()],
        hasTranscript: count > 0,
        // Onglet Audio de la Diffusion : titre et description affichés sur les plateformes d'écoute (null : pas encore rédigée).
        diffusion: {
          audioTitle: episode.audioTitle,
          description: episode.description ? scriptToPlainText(episode.description) : null,
          audioPublishedAt: episode.audioPublishedAt ? episode.audioPublishedAt.toISOString() : null,
        },
        // Repères posés pendant le tournage (temps depuis le départ du chrono, pas forcément calé sur le début des rushs).
        shoot: {
          // Préparation du tournage (module Tournage) : date et heure prévues (heure de Paris), mode et lieu (adresse ou lien de visio).
          plannedAt: episode.shootAt ? episode.shootAt.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" }) : null,
          plannedAtIso: episode.shootAt ? episode.shootAt.toISOString() : null,
          mode: episode.shootMode === "STUDIO" ? "studio" : episode.shootMode === "HOME" ? "à domicile" : episode.shootMode === "REMOTE" ? "à distance" : null,
          place: episode.shootPlace,
          startedAt: episode.shootStartedAt ? episode.shootStartedAt.toISOString() : null,
          endedAt: episode.shootEndedAt ? episode.shootEndedAt.toISOString() : null,
          markers: shootMarkers.map((m) => formatShootTime(m.atMs)),
        },
      });
    }
  );

  server.registerTool(
    "get_transcript",
    {
      title: "Transcript d'un épisode",
      description:
        "Texte complet du transcript, par prises de parole avec le nom des locuteurs et, au choix, les horodatages [mm:ss]. Les longs transcripts sont découpés : si `hasMore` est vrai, relance avec `offset` = `nextOffset`. Avec `wordTimestamps`, chaque mot est suivi de son horodatage précis en secondes, mot(12.34) : à utiliser sur une fenêtre `fromSec`/`toSec` (un extrait) pour caler une coupe ou des sous-titres au mot près, sans avoir à retranscrire l'audio.",
      inputSchema: {
        episodeId: z.string(),
        withTimestamps: z.boolean().optional().describe("Ajouter l'horodatage de chaque prise de parole (défaut : oui)"),
        wordTimestamps: z.boolean().optional().describe("Horodatage de chaque mot, en secondes (défaut : non). Réserve-le à une fenêtre fromSec/toSec, c'est volumineux."),
        fromSec: z.number().min(0).optional().describe("Début de la fenêtre en secondes (surtout avec wordTimestamps)"),
        toSec: z.number().min(0).optional().describe("Fin de la fenêtre en secondes (surtout avec wordTimestamps)"),
        offset: z.number().int().min(0).optional().describe("Position de départ en caractères (défaut : 0)"),
        limit: z.number().int().min(1000).max(100000).optional().describe("Nombre maximum de caractères renvoyés (défaut : 60000)"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ episodeId, withTimestamps = true, wordTimestamps = false, fromSec, toSec, offset = 0, limit = 60000 }) => {
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (wordTimestamps || fromSec !== undefined || toSec !== undefined) {
        const fromMs = fromSec !== undefined ? Math.round(fromSec * 1000) : 0;
        const toMs = toSec !== undefined ? Math.round(toSec * 1000) : Number.MAX_SAFE_INTEGER;
        if (toMs <= fromMs) return fail("Fenêtre invalide : toSec doit être supérieur à fromSec.");
        const rows = await prisma.transcriptSegment.findMany({
          where: { episodeId, startMs: { lt: Math.min(toMs, 2147483647) }, endMs: { gt: fromMs } },
          orderBy: { startMs: "asc" },
          select: { startMs: true, endMs: true, text: true, speaker: true, words: true },
        });
        if (rows.length === 0) return fail("Aucun transcript dans cette fenêtre.");
        const names = await speakerNames(episodeId);
        let missing = false;
        let lastSpeaker: string | null | undefined;
        const lines = rows.map((r) => {
          const who = r.speaker ? names.get(r.speaker) ?? r.speaker : null;
          const head = r.speaker !== lastSpeaker ? `${who ? `${who} : ` : ""}` : "";
          lastSpeaker = r.speaker;
          const words = Array.isArray(r.words) ? (r.words as { text?: string; startMs?: number }[]) : null;
          let body = r.text.trim();
          if (wordTimestamps) {
            if (words && words.length > 0) body = words.map((w) => `${String(w.text ?? "").trim()}(${((w.startMs ?? 0) / 1000).toFixed(2)})`).join(" ");
            else missing = true;
          }
          return `[${(r.startMs / 1000).toFixed(2)}-${(r.endMs / 1000).toFixed(2)}s] ${head}${body}`;
        });
        const out = lines.join("\n");
        const chunk = out.slice(offset, offset + limit);
        const more = offset + limit < out.length;
        return ok(
          `${chunk}${more ? `\n\n[Suite disponible : hasMore=true, nextOffset=${offset + limit}, total=${out.length} caractères]` : ""}${
            missing ? "\n\n[Attention : certaines phrases n'ont pas de timing par mot (transcript ancien), seul le début et la fin de la phrase sont fiables. Dis-le à l'utilisateur plutôt que d'inventer des timings.]" : ""
          }`
        );
      }
      const segments = await prisma.transcriptSegment.findMany({ where: { episodeId }, orderBy: { startMs: "asc" }, select: { startMs: true, text: true, speaker: true } });
      if (segments.length === 0) return fail("Cet épisode n'a pas encore de transcript.");
      const names = await speakerNames(episodeId);

      const text = groupBySpeaker(segments)
        .map((turn) => {
          const who = turn.speaker ? names.get(turn.speaker) ?? turn.speaker : null;
          const body = turn.segments.map((s) => s.text.trim()).join(" ");
          return `${withTimestamps ? `[${formatTime(turn.startMs)}] ` : ""}${who ? `${who} : ` : ""}${body}`;
        })
        .join("\n\n");

      const chunk = text.slice(offset, offset + limit);
      const hasMore = offset + limit < text.length;
      return ok(`${chunk}${hasMore ? `\n\n[Suite disponible : hasMore=true, nextOffset=${offset + limit}, total=${text.length} caractères]` : ""}`);
    }
  );

  server.registerTool(
    "search_transcript",
    {
      title: "Chercher dans un transcript",
      description: "Cherche un mot ou une expression dans le transcript d'un épisode et renvoie les passages trouvés avec leur horodatage et le locuteur.",
      inputSchema: { episodeId: z.string(), query: z.string().min(2).max(200), limit: z.number().int().min(1).max(50).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ episodeId, query, limit = 20 }) => {
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const segments = await prisma.transcriptSegment.findMany({
        where: { episodeId, text: { contains: query, mode: "insensitive" } },
        orderBy: { startMs: "asc" },
        take: limit,
        select: { startMs: true, text: true, speaker: true },
      });
      if (segments.length === 0) return ok("Aucun passage trouvé.");
      const names = await speakerNames(episodeId);
      return ok(segments.map((s) => `[${formatTime(s.startMs)}] ${s.speaker ? `${names.get(s.speaker) ?? s.speaker} : ` : ""}${s.text.trim()}`).join("\n\n"));
    }
  );

  server.registerTool(
    "save_script",
    {
      title: "Enregistrer le script",
      description: "Remplace le brouillon du script de l'épisode par le texte fourni (script complet, questions, notes). Mise en forme en Markdown, affichée telle quelle dans l'éditeur de naocast : # titre, ## sous-titre, **gras**, *italique*, <u>souligné</u>, lignes vides entre les paragraphes. Refusé si le script est déjà validé : l'utilisateur doit d'abord retirer la validation dans naocast.",
      inputSchema: { episodeId: z.string(), script: z.string().max(100000) },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ episodeId, script }) => {
      const lock = locked("script", "Script");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (episode.scriptValidated) return fail("Le script est validé : demande à l'utilisateur de retirer la validation dans le module Script avant de le modifier.");
      await prisma.episode.update({ where: { id: episodeId }, data: { scriptDraft: scriptToHtml(script) } });
      return ok("Script enregistré.");
    }
  );

  server.registerTool(
    "list_guests",
    {
      title: "Invités du podcast",
      description: "Le pool d'invités du podcast avec leurs mots clés et réseaux, et les épisodes où ils sont rattachés.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(user.userId), select: { id: true } });
      if (!podcast) return fail("Aucun podcast configuré sur ce compte.");
      const guests = await prisma.guest.findMany({ where: { podcastId: podcast.id }, orderBy: { name: "asc" }, include: { episodeGuests: { select: { episodeId: true } } } });
      return json(
        guests.map((g) => ({ id: g.id, name: g.name, media: g.mediaName, tags: g.tags, socialLinks: g.socialLinks, episodeIds: g.episodeGuests.map((e) => e.episodeId) }))
      );
    }
  );

  server.registerTool(
    "set_guest_tags",
    {
      title: "Mots clés d'un invité",
      description: "Remplace les mots clés d'un invité. Ils servent à faire remonter les invités pertinents par rapport au script d'un épisode.",
      inputSchema: { guestId: z.string(), tags: z.array(z.string().max(40)).max(20) },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ guestId, tags }) => {
      const lock = locked("invites", "Invités");
      if (lock) return lock;
      const guest = await prisma.guest.findUnique({ where: { id: guestId }, include: { podcast: { select: { userId: true } } } });
      if (!guest || guest.podcast.userId !== user.userId) return fail("Invité introuvable.");
      const clean = normalizeTags(tags);
      await prisma.guest.update({ where: { id: guestId }, data: { tags: clean } });
      return ok(`Mots clés enregistrés : ${clean.join(", ") || "(aucun)"}.`);
    }
  );

  server.registerTool(
    "create_guest",
    {
      title: "Créer un invité",
      description:
        "Ajoute un invité au pool du podcast (nom, média, réseaux, mots clés). Si un invité du même nom existe déjà, il n'est pas dupliqué : son identifiant est renvoyé. Ne le rattache à aucun épisode (utiliser add_guest_to_episode ensuite).",
      inputSchema: {
        name: z.string().min(1).max(200),
        media: z.string().max(200).optional().describe("Média, entreprise ou projet de l'invité"),
        socialLinks: z.array(z.object({ platform: z.enum(["instagram", "linkedin", "youtube"]), url: z.string().url() })).max(6).optional(),
        tags: z.array(z.string().max(40)).max(20).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ name, media, socialLinks, tags }) => {
      const lock = locked("invites", "Invités");
      if (lock) return lock;
      const podcast = await prisma.podcast.findFirst({ where: await activePodcastWhere(user.userId), select: { id: true } });
      if (!podcast) return fail("Aucun podcast configuré sur ce compte.");
      const existing = await prisma.guest.findFirst({ where: { podcastId: podcast.id, name: { equals: name.trim(), mode: "insensitive" } } });
      if (existing) return ok(`Cet invité existe déjà dans le pool (id ${existing.id}), rien n'a été créé.`);
      const guest = await prisma.guest.create({
        data: {
          podcastId: podcast.id,
          name: name.trim(),
          mediaName: media?.trim() || null,
          socialLinks: (socialLinks ?? []) as unknown as Prisma.InputJsonValue,
          tags: normalizeTags(tags ?? []),
        },
      });
      return ok(`Invité créé dans le pool (id ${guest.id}).`);
    }
  );

  server.registerTool(
    "add_guest_to_episode",
    {
      title: "Ajouter un invité à un épisode",
      description: "Rattache un invité du pool à un épisode (casting). Refusé si le casting de l'épisode est déjà validé : l'utilisateur doit d'abord retirer la validation dans naocast.",
      inputSchema: { episodeId: z.string(), guestId: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ episodeId, guestId }) => {
      const lock = locked("invites", "Invités");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (episode.guestsCastingValidated) return fail("Le casting de cet épisode est validé : demande à l'utilisateur de retirer la validation dans le module Invités.");
      const guest = await prisma.guest.findUnique({ where: { id: guestId } });
      if (!guest || guest.podcastId !== episode.podcastId) return fail("Invité introuvable dans le pool de ce podcast.");
      const already = await prisma.episodeGuest.findUnique({ where: { episodeId_guestId: { episodeId, guestId } } });
      if (already) return ok(`${guest.name} est déjà rattaché à cet épisode.`);
      const maxOrder = await prisma.episodeGuest.aggregate({ where: { episodeId }, _max: { order: true } });
      await prisma.episodeGuest.create({ data: { episodeId, guestId, order: (maxOrder._max.order ?? -1) + 1 } });
      return ok(`${guest.name} ajouté à l'épisode.`);
    }
  );

  server.registerTool(
    "remove_guest_from_episode",
    {
      title: "Retirer un invité d'un épisode",
      description: "Détache un invité d'un épisode. L'invité reste dans le pool du podcast. Refusé si le casting de l'épisode est validé.",
      inputSchema: { episodeId: z.string(), guestId: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ episodeId, guestId }) => {
      const lock = locked("invites", "Invités");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (episode.guestsCastingValidated) return fail("Le casting de cet épisode est validé : demande à l'utilisateur de retirer la validation dans le module Invités.");
      const removed = await prisma.episodeGuest.deleteMany({ where: { episodeId, guestId } });
      return ok(removed.count > 0 ? "Invité retiré de l'épisode (il reste dans le pool)." : "Cet invité n'était pas rattaché à l'épisode.");
    }
  );

  // Fichiers : rushs, épisode final et bibliothèque de médias du podcast. Chaque fichier est désigné par
  // un identifiant (« rush:… », « final:video », « media:… », « podcast:jingle »…) à passer à get_file_url.
  server.registerTool(
    "list_episode_files",
    {
      title: "Fichiers d'un épisode",
      description:
        "Liste les fichiers utiles pour monter un épisode : rushs importés, vidéo finale déjà déposée, et médias du podcast (générique de début et de fin, jingle, logo, pochette, bibliothèque de sons et musiques). Chaque fichier a un identifiant à donner à get_file_url pour le télécharger.",
      inputSchema: { episodeId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ episodeId }) => {
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const [rushes, exportsList, podcast] = await Promise.all([
        prisma.rushSource.findMany({ where: { episodeId, status: "READY" }, orderBy: { createdAt: "asc" } }),
        prisma.exportAsset.findMany({ where: { episodeId } }),
        prisma.podcast.findUnique({ where: { id: episode.podcastId }, include: { mediaAssets: { orderBy: { createdAt: "asc" } } } }),
      ]);
      const podcastFiles = [
        ["intro", "Générique de début", podcast?.introKey],
        ["outro", "Générique de fin", podcast?.outroKey],
        ["jingle", "Jingle", podcast?.jingleKey],
        ["logo", "Logo permanent (à incruster)", podcast?.logoKey],
        ["cover", "Pochette", podcast?.coverKey],
      ].filter(([, , key]) => !!key);
      return json({
        status: episode.status,
        rushes: rushes.map((r) => ({
          id: `rush:${r.id}`,
          name: r.originalFilename || r.externalRef,
          durationSec: r.durationSec,
          sizeBytes: r.fileSizeBytes != null ? Number(r.fileSizeBytes) : null,
        })),
        final: exportsList.map((e) => ({ id: `final:${e.type.toLowerCase()}`, type: e.type })),
        podcastMedia: podcastFiles.map(([key, label]) => ({ id: `podcast:${key}`, label })),
        mediaLibrary: (podcast?.mediaAssets ?? []).map((a) => ({ id: `media:${a.id}`, name: a.name, type: a.type, mimeType: a.mimeType })),
      });
    }
  );

  server.registerTool(
    "get_file_url",
    {
      title: "Lien de téléchargement d'un fichier",
      description:
        "Renvoie un lien de téléchargement temporaire (1 heure) pour un fichier désigné par list_episode_files. Télécharge-le ensuite (par exemple avec curl -L -o) pour le monter en local avec ffmpeg.",
      inputSchema: { episodeId: z.string(), fileId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ episodeId, fileId }) => {
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const [kind, ref] = fileId.split(":");
      let key: string | null = null;
      let name = fileId;
      if (kind === "rush") {
        const rush = await prisma.rushSource.findFirst({ where: { id: ref, episodeId } });
        key = rush?.storageKey ?? null;
        name = rush?.originalFilename ?? name;
      } else if (kind === "final") {
        const asset = await prisma.exportAsset.findFirst({ where: { episodeId, type: ref === "audio" ? "AUDIO" : "VIDEO" }, orderBy: { createdAt: "desc" } });
        key = asset?.storageKey ?? null;
      } else if (kind === "media") {
        const asset = await prisma.mediaAsset.findFirst({ where: { id: ref, podcastId: episode.podcastId } });
        key = asset?.key ?? null;
        name = asset?.name ?? name;
      } else if (kind === "podcast") {
        const podcast = await prisma.podcast.findUnique({ where: { id: episode.podcastId } });
        const keys: Record<string, string | null | undefined> = {
          intro: podcast?.introKey,
          outro: podcast?.outroKey,
          jingle: podcast?.jingleKey,
          logo: podcast?.logoKey,
          cover: podcast?.coverKey,
        };
        key = keys[ref] ?? null;
      }
      if (!key) return fail("Fichier introuvable.");
      return json({ name, url: await getSignedDownloadUrl(key, 3600), expiresInSeconds: 3600 });
    }
  );

  server.registerTool(
    "create_final_upload",
    {
      title: "Préparer le dépôt de la vidéo finale",
      description:
        "Étape 1 du dépôt du montage terminé : renvoie une URL d'envoi (méthode PUT, corps = le fichier vidéo, en-tête Content-Type identique à contentType) et une clé. Envoie le fichier (par exemple curl -T fichier -H 'Content-Type: …' URL), puis appelle complete_final_upload avec la clé. Une seule vidéo finale par épisode : naocast en extrait l'audio. Refusé si l'utilisateur a déjà validé le montage.",
      inputSchema: {
        episodeId: z.string(),
        filename: z.string().min(1).max(300),
        contentType: z.string().max(200).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ episodeId, filename, contentType }) => {
      const lock = locked("montage", "Montage");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (episode.status === "EXPORTED") return fail("Le montage est validé : demande à l'utilisateur de retirer la validation dans le module Montage.");
      if (storageMode !== "s3") return fail("Le dépôt par le connecteur n'est pas disponible dans cet environnement.");
      try {
        await assertStorageAvailable(user.userId);
      } catch (err) {
        if (err instanceof StorageQuotaError) return fail(err.message);
        throw err;
      }
      const type = contentType || "video/mp4";
      const key = `episodes/${episodeId}/final/${randomUUID()}-${filename.replace(/[\\/]/g, "_")}`;
      return json({ key, uploadUrl: await getSignedUploadUrl(key, type), method: "PUT", contentType: type, expiresInSeconds: 6 * 3600 });
    }
  );

  server.registerTool(
    "complete_final_upload",
    {
      title: "Terminer le dépôt de la vidéo finale",
      description:
        "Étape 2 : à appeler une fois la vidéo envoyée avec l'URL de create_final_upload. Enregistre le fichier comme vidéo finale ; naocast en extrait l'audio, puis l'utilisateur relit et valide le montage dans naocast.",
      inputSchema: { episodeId: z.string(), key: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ episodeId, key }) => {
      const lock = locked("montage", "Montage");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (episode.status === "EXPORTED") return fail("Le montage est validé : demande à l'utilisateur de retirer la validation dans le module Montage.");
      if (!key.startsWith(`episodes/${episodeId}/final/`)) return fail("Clé de fichier invalide.");
      if (!(await listAllObjects(key)).some((o) => o.key === key)) return fail("Fichier introuvable : envoie-le d'abord avec l'URL fournie.");
      await registerFinalVideo(episodeId, key);
      return ok("Vidéo déposée. naocast en extrait l'audio, puis l'utilisateur pourra relire et valider le montage.");
    }
  );

  server.registerTool(
    "update_episode_description",
    {
      title: "Modifier la description de l'épisode",
      description:
        "Remplace la description de l'épisode (onglet Audio de la Diffusion : texte affiché sur les plateformes d'écoute). Mise en forme en Markdown, comme save_script : # titre, **gras**, *italique*, lignes vides entre les paragraphes. Enregistre seulement le texte : ne publie ni ne planifie rien. Lis d'abord la description actuelle dans get_episode (diffusion.description) pour ne pas écraser un texte existant sans le dire à l'utilisateur. Une chaîne vide efface la description.",
      inputSchema: { episodeId: z.string(), description: z.string().max(20000) },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ episodeId, description }) => {
      const lock = locked("diffusion", "Diffusion");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const html = description.trim() ? scriptToHtml(description) : "";
      await prisma.episode.update({ where: { id: episodeId }, data: { description: html || null } });
      return ok(html ? "Description enregistrée (elle n'est pas publiée : la publication se fait dans naocast)." : "Description effacée.");
    }
  );

  server.registerTool(
    "schedule_episode_audio",
    {
      title: "Publier ou programmer l'audio de l'épisode",
      description:
        "Gère la publication de l'audio dans le flux RSS (donc sur Spotify, Apple Podcasts, Deezer). action : publish_now (publie tout de suite), schedule (programme à publishAt, date et heure avec fuseau, par exemple 2026-12-22T07:30:00+01:00) ou unpublish (retire du flux). Sans action, seul le titre audio change. title : titre affiché dans les applications d'écoute (vide = titre de l'épisode). ATTENTION : publish_now et schedule rendent l'épisode public. Demande toujours l'accord explicite de l'utilisateur, avec la date et l'heure, avant de les appeler. Prérequis : audio final prêt (Montage validé), hébergement choisi et informations du podcast complètes ; sinon l'outil dit ce qui manque.",
      inputSchema: {
        episodeId: z.string(),
        action: z.enum(["publish_now", "schedule", "unpublish"]).optional(),
        publishAt: z.string().datetime({ offset: true }).optional().describe("Requis avec schedule, ex. 2026-12-22T07:30:00+01:00"),
        title: z.string().max(300).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ episodeId, action, publishAt, title }) => {
      const lock = locked("diffusion", "Diffusion");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (action === "schedule" && !publishAt) return fail("Donne la date et l'heure de publication (publishAt).");
      if (action !== "schedule" && publishAt) return fail("publishAt ne s'utilise qu'avec action = schedule.");
      if (action === "schedule" && new Date(publishAt!).getTime() <= Date.now()) return fail("La date de publication est dans le passé : utilise publish_now pour publier tout de suite.");

      if (action === "publish_now" || action === "schedule") {
        const audio = await prisma.exportAsset.findFirst({ where: { episodeId, type: "AUDIO" } });
        if (!audio) return fail("L'audio n'est pas encore prêt : l'épisode final doit être déposé et validé dans Montage.");
        const podcast = await prisma.podcast.findUnique({ where: { id: episode.podcastId } });
        if (!podcast?.hostingMode) return fail("Le podcast n'est pas encore hébergé par naocast : l'utilisateur doit choisir l'hébergement audio dans Mon podcast.");
        const missing = missingHostingFields(podcast);
        if (missing.length) return fail(`Informations du podcast à compléter avant la publication : ${missing.join(", ")}.`);
      }

      const alreadyLive = episode.audioPublishedAt && episode.audioPublishedAt <= new Date() ? episode.audioPublishedAt : null;
      const updated = await prisma.episode.update({
        where: { id: episodeId },
        data: {
          ...(title !== undefined ? { audioTitle: title.trim() || null } : {}),
          ...(action === "schedule" ? { audioPublishedAt: new Date(publishAt!) } : {}),
          ...(action === "publish_now" ? { audioPublishedAt: alreadyLive ?? new Date() } : {}),
          ...(action === "unpublish" ? { audioPublishedAt: null } : {}),
        },
      });
      return json({
        audioTitle: updated.audioTitle,
        audioPublishedAt: updated.audioPublishedAt?.toISOString() ?? null,
        state: !updated.audioPublishedAt ? "non publié" : updated.audioPublishedAt <= new Date() ? "publié dans le flux" : "programmé",
      });
    }
  );

  // Module Miniature : miniature vidéo 16/9 (lecture) et pochette audio carrée (dépôt, mêmes règles que l'écran naocast).
  async function modifiedAt(key: string | null | undefined): Promise<string | null> {
    if (!key) return null;
    const found = (await listAllObjects(key)).find((o) => o.key === key);
    return found?.lastModified ? found.lastModified.toISOString() : null;
  }

  server.registerTool(
    "get_episode_thumbnail",
    {
      title: "Miniature d'un épisode",
      description:
        "Renvoie la miniature vidéo 16/9 de l'épisode (lien de téléchargement valable 1 heure et date de dernière modification), ou null si elle n'existe pas. Renvoie aussi la date de la pochette audio de l'épisode si elle existe (sans lien : pour la pochette, utilise upload_episode_cover).",
      inputSchema: { episodeId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ episodeId }) => {
      const lock = locked("miniature", "Miniature");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const [thumbUpdatedAt, coverUpdatedAt] = await Promise.all([modifiedAt(episode.thumbnailKey), modifiedAt(episode.coverKey)]);
      return json({
        thumbnail: episode.thumbnailKey ? { url: await getSignedDownloadUrl(episode.thumbnailKey, 3600), updatedAt: thumbUpdatedAt, expiresInSeconds: 3600 } : null,
        cover: episode.coverKey ? { updatedAt: coverUpdatedAt } : null,
      });
    }
  );

  const COVER_TYPES = ["image/jpeg", "image/png", "image/webp"];

  server.registerTool(
    "upload_episode_cover",
    {
      title: "Préparer le dépôt de la pochette audio",
      description:
        "Étape 1 du dépôt de la pochette audio de l'épisode (image carrée affichée par les applications d'écoute) : renvoie une URL d'envoi (méthode PUT, corps = le fichier image JPG, PNG ou WebP, en-tête Content-Type identique à contentType) et une clé. Envoie le fichier (par exemple curl -T fichier -H 'Content-Type: …' URL), puis appelle complete_episode_cover avec la clé. Remplace la pochette actuelle.",
      inputSchema: {
        episodeId: z.string(),
        filename: z.string().min(1).max(300),
        contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ episodeId, filename, contentType }) => {
      const lock = locked("miniature", "Miniature");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (storageMode !== "s3") return fail("Le dépôt par le connecteur n'est pas disponible dans cet environnement.");
      if (!COVER_TYPES.includes(contentType)) return fail("Format non pris en charge : image JPG, PNG ou WebP.");
      try {
        await assertStorageAvailable(user.userId);
      } catch (err) {
        if (err instanceof StorageQuotaError) return fail(err.message);
        throw err;
      }
      const key = `episodes/${episodeId}/miniature/upload-${randomUUID()}-${filename.replace(/[^\w.\-]+/g, "_")}`;
      return json({ key, uploadUrl: await getSignedUploadUrl(key, contentType), method: "PUT", contentType, expiresInSeconds: 3600 });
    }
  );

  server.registerTool(
    "complete_episode_cover",
    {
      title: "Terminer le dépôt de la pochette audio",
      description:
        "Étape 2 : à appeler une fois l'image envoyée avec l'URL de upload_episode_cover. Enregistre le fichier comme pochette audio de l'épisode (ramenée à environ 1 Mo si elle est plus lourde) et remplace la précédente.",
      inputSchema: { episodeId: z.string(), key: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ episodeId, key }) => {
      const lock = locked("miniature", "Miniature");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (!key.startsWith(`episodes/${episodeId}/miniature/upload-`)) return fail("Clé de fichier invalide.");
      if (!(await listAllObjects(key)).some((o) => o.key === key)) return fail("Fichier introuvable : envoie-le d'abord avec l'URL fournie.");
      const raw = await getObjectBuffer(key);
      const ext = key.toLowerCase().endsWith(".png") ? "image/png" : key.toLowerCase().endsWith(".webp") ? "image/webp" : "image/jpeg";
      let img;
      try {
        img = await optimizeCover(raw, ext);
      } catch {
        await deleteObject(key).catch(() => {});
        return fail("Image illisible : envoie un fichier JPG, PNG ou WebP valide.");
      }
      const finalKey = `episodes/${episodeId}/miniature/${randomUUID()}-cover.${img.ext}`;
      await putObject(finalKey, img.buffer, img.mimeType);
      const previous = episode.coverKey;
      await prisma.episode.update({ where: { id: episodeId }, data: { coverKey: finalKey } });
      await deleteObject(key).catch(() => {});
      if (previous) await deleteObject(previous).catch(() => {});
      return ok("Pochette audio enregistrée.");
    }
  );

  server.registerTool(
    "upload_episode_thumbnail",
    {
      title: "Préparer le dépôt de la miniature vidéo",
      description:
        "Étape 1 du dépôt de la miniature vidéo 16/9 de l'épisode (celle de YouTube, pas la pochette audio carrée) : renvoie une URL d'envoi (méthode PUT, corps = le fichier image JPG, PNG ou WebP, en-tête Content-Type identique à contentType) et une clé. Envoie le fichier (par exemple curl -T fichier -H 'Content-Type: …' URL), puis appelle complete_episode_thumbnail avec la clé. Remplace la miniature actuelle.",
      inputSchema: {
        episodeId: z.string(),
        filename: z.string().min(1).max(300),
        contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ episodeId, filename, contentType }) => {
      const lock = locked("miniature", "Miniature");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (storageMode !== "s3") return fail("Le dépôt par le connecteur n'est pas disponible dans cet environnement.");
      if (!COVER_TYPES.includes(contentType)) return fail("Format non pris en charge : image JPG, PNG ou WebP.");
      try {
        await assertStorageAvailable(user.userId);
      } catch (err) {
        if (err instanceof StorageQuotaError) return fail(err.message);
        throw err;
      }
      const key = `episodes/${episodeId}/miniature/thumb-upload-${randomUUID()}-${filename.replace(/[^\w.\-]+/g, "_")}`;
      return json({ key, uploadUrl: await getSignedUploadUrl(key, contentType), method: "PUT", contentType, expiresInSeconds: 3600 });
    }
  );

  server.registerTool(
    "complete_episode_thumbnail",
    {
      title: "Terminer le dépôt de la miniature vidéo",
      description:
        "Étape 2 : à appeler une fois l'image envoyée avec l'URL de upload_episode_thumbnail. Enregistre le fichier comme miniature vidéo de l'épisode et remplace la précédente. Si l'image n'est pas au format 16/9, le fichier est gardé et un avertissement est renvoyé.",
      inputSchema: { episodeId: z.string(), key: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ episodeId, key }) => {
      const lock = locked("miniature", "Miniature");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      if (!key.startsWith(`episodes/${episodeId}/miniature/thumb-upload-`)) return fail("Clé de fichier invalide.");
      if (!(await listAllObjects(key)).some((o) => o.key === key)) return fail("Fichier introuvable : envoie-le d'abord avec l'URL fournie.");
      const raw = await getObjectBuffer(key);
      let width = 0;
      let height = 0;
      try {
        const meta = await sharp(raw).metadata();
        width = meta.width ?? 0;
        height = meta.height ?? 0;
      } catch {
        await deleteObject(key).catch(() => {});
        return fail("Image illisible : envoie un fichier JPG, PNG ou WebP valide.");
      }
      const mime = key.toLowerCase().endsWith(".png") ? "image/png" : key.toLowerCase().endsWith(".webp") ? "image/webp" : "image/jpeg";
      const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const finalKey = `episodes/${episodeId}/miniature/${randomUUID()}-thumbnail.${ext}`;
      await putObject(finalKey, raw, mime);
      const previous = episode.thumbnailKey;
      await prisma.episode.update({ where: { id: episodeId }, data: { thumbnailKey: finalKey } });
      await deleteObject(key).catch(() => {});
      if (previous) await deleteObject(previous).catch(() => {});
      const ratio = height ? width / height : 0;
      const warning = ratio < 1.7 || ratio > 1.85 ? ` Attention : l'image fait ${width} x ${height}, pas du 16/9 (1920 x 1080 conseillé) : YouTube risque de la recadrer.` : "";
      return ok(`Miniature vidéo enregistrée (${width} x ${height}).${warning}`);
    }
  );

  // Extraits : passages de l'épisode à sortir en vidéos courtes. Claude peut lire le tableau et proposer des idées
  // (statut « Idée », mention « Proposé par Claude »), que l'utilisateur garde ou écarte dans naocast.
  server.registerTool(
    "list_clips",
    {
      title: "Extraits d'un épisode",
      description: "Liste les extraits (idées, à monter, prêts, publiés) d'un épisode, avec leur titre, leur passage [mm:ss] et leur statut.",
      inputSchema: { episodeId: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ episodeId }) => {
      const lock = locked("extraits", "Extraits");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const clips = await prisma.clip.findMany({ where: { episodeId }, orderBy: { createdAt: "asc" } });
      return json(
        clips.map((c) => ({ id: c.id, title: c.title, start: c.endMs > c.startMs ? formatTime(c.startMs) : null, end: c.endMs > c.startMs ? formatTime(c.endMs) : null, status: c.status, source: c.source, excerpt: c.excerpt, description: c.description, publishDate: c.publishDate ? c.publishDate.toISOString().slice(0, 10) : null }))
      );
    }
  );

  server.registerTool(
    "create_clip",
    {
      title: "Proposer un extrait",
      description:
        "Ajoute une idée d'extrait à un épisode : un passage du transcript, du début à la fin, avec un titre accrocheur. Les bornes sont les horodatages [mm:ss] ou [h:mm:ss] lus dans get_transcript. L'extrait arrive dans la colonne « Idées » ; l'utilisateur décide de le garder.",
      inputSchema: {
        episodeId: z.string(),
        title: z.string().min(1).max(200),
        start: z.string().describe("Début du passage, par exemple 09:40"),
        end: z.string().describe("Fin du passage, par exemple 10:22"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ episodeId, title, start, end }) => {
      const lock = locked("extraits", "Extraits");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const toMs = (value: string): number | null => {
        const parts = value.trim().split(":").map(Number);
        if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
        return parts.reduce((acc, n) => acc * 60 + n, 0) * 1000;
      };
      const startMs = toMs(start);
      const endMs = toMs(end);
      if (startMs === null || endMs === null || endMs <= startMs) return fail("Passage invalide : donne un début et une fin au format mm:ss, la fin après le début.");
      const segments = await prisma.transcriptSegment.findMany({ where: { episodeId, endMs: { gt: startMs }, startMs: { lt: endMs } }, orderBy: { startMs: "asc" }, select: { text: true } });
      const clip = await prisma.clip.create({
        data: { episodeId, title, startMs, endMs, excerpt: segments.map((s) => s.text.trim()).join(" ").slice(0, 5000), source: "CLAUDE" },
      });
      return ok(`Extrait ajouté aux idées (id ${clip.id}).`);
    }
  );

  server.registerTool(
    "update_clip",
    {
      title: "Modifier un extrait",
      description:
        "Met à jour un extrait existant : titre, description pour la diffusion (la légende sous le short), date de publication prévue (AAAA-MM-JJ, informative) et statut (IDEA = Idées, TO_EDIT = À monter, READY = Prêt, PUBLISHED = Publié). Ne donne que les champs à changer ; description ou publishDate vides les effacent. Utilise list_clips pour récupérer l'id.",
      inputSchema: {
        episodeId: z.string(),
        clipId: z.string(),
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(5000).optional(),
        publishDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().describe("AAAA-MM-JJ, ou chaîne vide pour effacer"),
        status: z.enum(["IDEA", "TO_EDIT", "READY", "PUBLISHED"]).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ episodeId, clipId, title, description, publishDate, status }) => {
      const lock = locked("extraits", "Extraits");
      if (lock) return lock;
      const episode = await ownedEpisode(user.userId, episodeId);
      if (!episode) return fail("Épisode introuvable.");
      const clip = await prisma.clip.findFirst({ where: { id: clipId, episodeId } });
      if (!clip) return fail("Extrait introuvable.");
      const data: { title?: string; description?: string | null; publishDate?: Date | null; status?: string } = {};
      if (title !== undefined) data.title = title;
      if (description !== undefined) data.description = description.trim() || null;
      if (publishDate !== undefined) data.publishDate = publishDate ? new Date(`${publishDate}T00:00:00.000Z`) : null;
      if (status !== undefined) data.status = status;
      if (Object.keys(data).length === 0) return fail("Rien à modifier : donne au moins un champ.");
      await prisma.clip.update({ where: { id: clipId }, data });
      return ok("Extrait mis à jour.");
    }
  );

  const ownPodcastId = async () => (await prisma.podcast.findFirst({ where: await activePodcastWhere(user.userId), select: { id: true } }))?.id ?? null;

  server.registerTool(
    "list_checklist",
    {
      title: "Checklist",
      description: "Liste les tâches de la checklist de l'utilisateur (panneau à droite de naocast, commun à tous les modules), avec leur identifiant et si elles sont cochées.",
      annotations: { readOnlyHint: true },
    },
    async () => {
      const podcastId = await ownPodcastId();
      if (!podcastId) return fail("Aucun podcast configuré sur ce compte.");
      const items = await prisma.checklistItem.findMany({ where: { podcastId }, orderBy: { createdAt: "asc" } });
      return json(items.map((i) => ({ id: i.id, text: i.text, done: i.done })));
    }
  );

  server.registerTool(
    "add_checklist_item",
    {
      title: "Ajouter une tâche",
      description: "Ajoute une tâche à cocher à la checklist de l'utilisateur.",
      inputSchema: { text: z.string().trim().min(1).max(300).describe("Texte de la tâche") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ text }) => {
      const podcastId = await ownPodcastId();
      if (!podcastId) return fail("Aucun podcast configuré sur ce compte.");
      const item = await prisma.checklistItem.create({ data: { podcastId, text } });
      return ok(`Tâche ajoutée (id ${item.id}).`);
    }
  );

  server.registerTool(
    "set_checklist_item_done",
    {
      title: "Cocher une tâche",
      description: "Coche ou décoche une tâche de la checklist (identifiant lu avec list_checklist).",
      inputSchema: { itemId: z.string(), done: z.boolean().describe("true pour cocher, false pour décocher") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ itemId, done }) => {
      const podcastId = await ownPodcastId();
      const item = podcastId ? await prisma.checklistItem.findFirst({ where: { id: itemId, podcastId } }) : null;
      if (!item) return fail("Tâche introuvable.");
      await prisma.checklistItem.update({ where: { id: itemId }, data: { done } });
      return ok(done ? "Tâche cochée." : "Tâche décochée.");
    }
  );

  return server;
}
