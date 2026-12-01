import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { PLAN_STORAGE_GB } from "@/lib/plan";
import { getUserStorage } from "@/lib/storageStats";
import { GB, formatSize } from "@/lib/formatSize";
import type { Plan } from "@/app/generated/prisma/client";

// Stockage inclus par forfait (10 Go basic, 50 Go infinity et lifetime) : mesure, blocage des envois et textes affichés.
// Les comptes gratuits d'avant le changement d'offre gardent leur accès tel quel : pas de plafond pour eux.
export { GB, formatSize };

export function storageLimitBytes(plan: Plan): number | null {
  if (plan === "FREE") return null;
  return PLAN_STORAGE_GB[plan] * GB;
}

export interface StorageStatus {
  plan: Plan;
  usedBytes: number;
  limitBytes: number | null; // null : pas de plafond
  reclaimableBytes: number;
}

// Âge maximal du rapport : 15 s pour bloquer un envoi (le plafond doit tenir même sur des envois rapprochés),
// plus long pour un simple affichage.
const CHECK_MAX_AGE_MS = 15_000;
const DISPLAY_MAX_AGE_MS = 60_000;

export async function getStorageStatus(userId: string, maxAgeMs: number = DISPLAY_MAX_AGE_MS): Promise<StorageStatus> {
  const [user, storage] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { plan: true } }),
    getUserStorage(userId, maxAgeMs),
  ]);
  return { plan: user.plan, usedBytes: storage.bytes, limitBytes: storageLimitBytes(user.plan), reclaimableBytes: storage.reclaimableBytes };
}

export class StorageQuotaError extends Error {
  readonly code = "STORAGE_FULL";
  constructor(message: string) {
    super(message);
    this.name = "StorageQuotaError";
  }
}

// Lève si l'envoi d'un fichier de `incomingBytes` octets (0 : taille inconnue, on vérifie seulement qu'il reste de la place)
// dépasse le stockage inclus dans le forfait.
export async function assertStorageAvailable(userId: string, incomingBytes = 0): Promise<void> {
  const status = await getStorageStatus(userId, CHECK_MAX_AGE_MS);
  if (status.limitBytes === null) return;
  const left = Math.max(0, status.limitBytes - status.usedBytes);
  const upsell = status.plan === "BASIC" ? " ou passe à naocast infinity (50 Go)" : "";

  if (incomingBytes > 0 && status.usedBytes + incomingBytes > status.limitBytes) {
    throw new StorageQuotaError(
      `Ce fichier (${formatSize(incomingBytes)}) ne tient pas dans ton stockage : il reste ${formatSize(left)} sur ${formatSize(status.limitBytes)}. Libère de la place dans « Gérer mon stockage »${upsell}.`
    );
  }
  if (status.usedBytes >= status.limitBytes) {
    throw new StorageQuotaError(
      `Ton stockage est plein (${formatSize(status.usedBytes)} sur ${formatSize(status.limitBytes)}). Libère de la place dans « Gérer mon stockage »${upsell}.`
    );
  }
}

// Pour les routes API : renvoie la réponse d'erreur (413) à retourner telle quelle, ou null si l'envoi peut continuer.
// `req` : taille annoncée du corps (envoi multipart) ; `bytes` : taille déclarée par le navigateur (envoi direct).
export async function guardStorage(userId: string, opts: { req?: Request; bytes?: number } = {}): Promise<NextResponse | null> {
  const declared = opts.bytes ?? Number(opts.req?.headers.get("content-length") ?? 0);
  try {
    await assertStorageAvailable(userId, Number.isFinite(declared) && declared > 0 ? declared : 0);
    return null;
  } catch (err) {
    if (err instanceof StorageQuotaError) return NextResponse.json({ error: err.message, code: err.code }, { status: 413 });
    throw err;
  }
}
