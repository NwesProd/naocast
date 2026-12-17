import { createHmac, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import { appUrl, sendEmail } from "@/lib/email";
import { registerFinalVideo } from "@/lib/finalDelivery";
import { deleteObject } from "@/lib/storage";
import { timecode } from "@/lib/timecode";
import type { EditorDelivery, EditorLink, ReviewComment } from "@/app/generated/prisma/client";

// Dépôt du montage par le monteur personnel (« Mon monteur ») via un lien privé reçu par email, puis relecture
// avec commentaires au timecode. Règles :
// - le monteur dépose une première version ;
// - tant que le podcasteur n'a pas renvoyé de commentaires (ou validé), il ne peut pas redéposer ;
// - le renvoi de commentaires rouvre le dépôt (V2, V3...) ; la validation du montage le ferme.

export const EDITOR_LINK_DAYS = 30;

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Bloc d'email « Déposer le montage », ajouté aux mails envoyés au monteur (le sien ou celui de l'équipe naocast).
export function depositBlockHtml(linkId: string): string {
  return `<h3 style="margin:24px 0 6px">Déposer le montage terminé</h3>
    <p>Quand le montage est prêt, dépose-le sur ce lien privé (sans compte, valable ${EDITOR_LINK_DAYS} jours). Le podcasteur est prévenu tout de suite et pourra te renvoyer des commentaires au timecode, puis tu déposeras une nouvelle version si besoin.</p>
    ${button(editorDepositUrl(linkId), "Déposer le montage")}`;
}

function sign(linkId: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "naocast").update(`editor-link:${linkId}`).digest("base64url").slice(0, 32);
}

// Jeton public d'un lien : identifiant + signature, il n'est pas stocké (on le recalcule pour les rappels par email).
export function editorLinkToken(linkId: string): string {
  return `${linkId}.${sign(linkId)}`;
}

export function editorDepositUrl(linkId: string): string {
  return `${appUrl()}/depot/${editorLinkToken(linkId)}`;
}

function linkIdFromToken(token: string): string | null {
  const [id, sig, ...rest] = token.split(".");
  if (!id || !sig || rest.length > 0) return null;
  const expected = sign(id);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

export type DeliveryWithComments = EditorDelivery & { comments: ReviewComment[] };

export type ResolvedLink =
  | { ok: false; reason: "invalid" | "expired" | "revoked" }
  | {
      ok: true;
      link: EditorLink;
      episode: { id: string; title: string | null; status: string; podcastTitle: string; ownerId: string; ownerEmail: string };
      deliveries: DeliveryWithComments[];
      latest: DeliveryWithComments | null;
      // Le monteur peut déposer : montage non validé, et soit aucune version encore, soit des commentaires renvoyés.
      canDeposit: boolean;
    };

export async function resolveEditorLink(token: string): Promise<ResolvedLink> {
  const id = linkIdFromToken(token);
  if (!id) return { ok: false, reason: "invalid" };
  const link = await prisma.editorLink.findUnique({
    where: { id },
    include: {
      episode: { include: { podcast: { include: { user: { select: { id: true, email: true } } } } } },
    },
  });
  if (!link) return { ok: false, reason: "invalid" };
  if (link.revokedAt) return { ok: false, reason: "revoked" };
  if (link.expiresAt <= new Date()) return { ok: false, reason: "expired" };

  const deliveries = await prisma.editorDelivery.findMany({
    where: { episodeId: link.episodeId },
    orderBy: { number: "asc" },
    include: { comments: { orderBy: { atMs: "asc" } } },
  });
  const latest = deliveries[deliveries.length - 1] ?? null;
  const status = link.episode.status;
  const canDeposit = status !== "EXPORTED" && (!latest || latest.status === "CHANGES_REQUESTED" || status === "FAILED");
  const { episode: ep, ...plainLink } = link;
  return {
    ok: true,
    link: plainLink,
    episode: { id: ep.id, title: ep.title, status, podcastTitle: ep.podcast.title, ownerId: ep.podcast.user.id, ownerEmail: ep.podcast.user.email },
    deliveries,
    latest,
    canDeposit,
  };
}

// Nouveau lien pour l'épisode (les précédents sont révoqués) : appelé à l'envoi au monteur.
export async function createEditorLink(episodeId: string, editorEmail: string, notes: string | undefined): Promise<EditorLink> {
  await prisma.editorLink.updateMany({ where: { episodeId, revokedAt: null }, data: { revokedAt: new Date() } });
  return prisma.editorLink.create({
    data: { episodeId, editorEmail, notes: notes?.trim() || null, expiresAt: new Date(Date.now() + EDITOR_LINK_DAYS * 24 * 3600 * 1000) },
  });
}

export function isVideoFile(filename: string, contentType: string | undefined): boolean {
  if (contentType && contentType.startsWith("video/")) return true;
  return /\.(mp4|mov|m4v|mkv|webm|avi|mxf)$/i.test(filename);
}

const mailShell = (title: string, body: string) => `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1F2A2E;line-height:1.5">
    <p style="font-weight:700;font-size:18px;margin:0 0 16px">naocast.</p>
    <h1 style="font-size:20px;margin:0 0 12px">${title}</h1>
    ${body}
  </div>`;

const button = (href: string, label: string) =>
  `<p style="margin:20px 0"><a href="${href}" style="background:#E85A2A;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:10px;display:inline-block">${label}</a></p>`;

// Enregistre une version déposée par le monteur : crée la version, la met en place comme vidéo finale de l'épisode
// (extraction de l'audio par le worker) et prévient le podcasteur.
export async function registerDelivery(args: {
  link: EditorLink;
  episode: { id: string; title: string | null; podcastTitle: string; ownerEmail: string };
  storageKey: string;
  filename: string;
  note: string | undefined;
}): Promise<{ number: number } | { conflict: true }> {
  const { link, episode, storageKey, filename } = args;
  const note = args.note?.trim().slice(0, 5000) || null;
  const last = await prisma.editorDelivery.aggregate({ where: { episodeId: episode.id }, _max: { number: true } });
  const number = (last._max.number ?? 0) + 1;
  try {
    await prisma.editorDelivery.create({ data: { episodeId: episode.id, linkId: link.id, number, storageKey, filename: filename.slice(0, 300), note } });
  } catch {
    // Deux dépôts simultanés : l'autre a gagné, ce fichier n'est rattaché à rien.
    await deleteObject(storageKey).catch(() => {});
    return { conflict: true };
  }
  await registerFinalVideo(episode.id, storageKey);

  const label = episode.title || episode.podcastTitle;
  await sendEmail({
    to: episode.ownerEmail,
    subject: `Ton monteur a déposé la version ${number} : ${label}`,
    html: mailShell(
      `Version ${number} reçue`,
      `<p>Ton monteur a déposé le montage de <strong>${escapeHtml(label)}</strong> (${escapeHtml(filename)}).</p>
       ${note ? `<p style="margin:16px 0 4px;font-weight:700">Note de ton monteur</p><p style="white-space:pre-wrap;background:#FFF3D6;border-radius:10px;padding:12px">${escapeHtml(note)}</p>` : ""}
       <p>naocast extrait l'audio, puis tu peux visionner la vidéo, la commenter au timecode et soit la valider, soit renvoyer tes commentaires à ton monteur.</p>
       ${button(`${appUrl()}/episodes/${episode.id}/montage`, "Relire le montage")}`
    ),
  }).catch((err) => console.warn("[depot] email au podcasteur non envoyé:", (err as Error).message));
  return { number };
}

// Renvoie les commentaires de la dernière version au monteur : le dépôt d'une nouvelle version devient possible.
export async function sendBackToEditor(episodeId: string): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const episode = await prisma.episode.findUnique({
    where: { id: episodeId },
    include: { podcast: { select: { title: true, user: { select: { email: true } } } } },
  });
  if (!episode) return { ok: false, error: "Épisode introuvable.", status: 404 };
  if (episode.status === "EXPORTED") return { ok: false, error: "Le montage est validé : retire d'abord la validation pour renvoyer des commentaires.", status: 409 };
  const latest = await prisma.editorDelivery.findFirst({ where: { episodeId }, orderBy: { number: "desc" }, include: { comments: { orderBy: { atMs: "asc" } }, link: true } });
  if (!latest) return { ok: false, error: "Aucune version déposée par un monteur.", status: 409 };
  if (latest.status !== "PENDING_REVIEW") return { ok: false, error: "Les commentaires de cette version ont déjà été renvoyés.", status: 409 };
  if (latest.comments.length === 0) return { ok: false, error: "Ajoute au moins un commentaire avant de renvoyer au monteur.", status: 400 };

  // Le lien est prolongé : le monteur a de nouveau la durée complète pour déposer sa nouvelle version.
  const link = await prisma.editorLink.update({
    where: { id: latest.linkId },
    data: { expiresAt: new Date(Date.now() + EDITOR_LINK_DAYS * 24 * 3600 * 1000), revokedAt: null },
  });

  const label = episode.title || episode.podcast.title;
  const list = latest.comments
    .map((c) => `<tr><td style="padding:6px 12px 6px 0;font-weight:700;white-space:nowrap;vertical-align:top;color:#E85A2A">${timecode(c.atMs)}</td><td style="padding:6px 0;white-space:pre-wrap">${escapeHtml(c.text)}</td></tr>`)
    .join("");
  try {
    await sendEmail({
    to: link.editorEmail,
    subject: `Retours sur la version ${latest.number} : ${label}`,
    html: mailShell(
      `Retours sur la version ${latest.number}`,
      `<p>Voici les commentaires sur <strong>${escapeHtml(label)}</strong>. Chaque numéro est l'instant de la vidéo concerné.</p>
       <table style="border-collapse:collapse;width:100%;margin:12px 0">${list}</table>
       <p>Quand les corrections sont faites, dépose la nouvelle version sur ton lien (il est valable ${EDITOR_LINK_DAYS} jours à partir d'aujourd'hui).</p>
       ${button(editorDepositUrl(link.id), `Déposer la version ${latest.number + 1}`)}`
    ),
    });
  } catch (err) {
    console.error("[depot] email de retours non envoyé:", (err as Error).message);
    return { ok: false, error: "L'e-mail au monteur n'a pas pu partir : réessaie dans un instant.", status: 502 };
  }
  // L'état ne change qu'une fois l'e-mail parti : sinon le monteur pourrait être débloqué sans avoir rien reçu.
  await prisma.editorDelivery.update({ where: { id: latest.id }, data: { status: "CHANGES_REQUESTED", reviewedAt: new Date() } });
  return { ok: true };
}
