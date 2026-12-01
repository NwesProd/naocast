"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatSize } from "@/lib/formatSize";
import { EPISODE_UPDATED_EVENT } from "@/components/SidebarNav";
import type { EpisodeStorage } from "@/lib/storageManage";

interface Props {
  plan: "FREE" | "BASIC" | "INFINITY" | "LIFETIME";
  usedBytes: number;
  limitBytes: number | null;
  reclaimableBytes: number;
  podcastBytes: number;
  episodes: EpisodeStorage[];
}

export function StorageManager({ plan, usedBytes, limitBytes, reclaimableBytes, podcastBytes, episodes }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const percent = limitBytes ? Math.min(100, Math.round((usedBytes / limitBytes) * 100)) : 0;
  const tone = percent >= 100 ? "bg-[#8A2E1F]" : percent >= 80 ? "bg-primary-button" : "bg-accent-teal";

  async function run(key: string, body: object, confirmText: string, doneText: string) {
    if (!window.confirm(confirmText)) return;
    setBusy(key);
    setError(null);
    setDone(null);
    try {
      const res = await fetch("/api/storage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Impossible de supprimer ces fichiers.");
      setDone(data.freedBytes ? `${doneText} ${formatSize(data.freedBytes)} libérés.` : doneText);
      window.dispatchEvent(new Event(EPISODE_UPDATED_EVENT));
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const btn = "rounded-pill border border-border bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-[#FAFAF8] transition disabled:opacity-50";

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-white p-5 space-y-3">
        <div className="flex items-baseline justify-between flex-wrap gap-2">
          <p className="font-display text-2xl font-bold text-ink">
            {formatSize(usedBytes)}
            {limitBytes ? <span className="text-base font-semibold text-text-muted"> sur {formatSize(limitBytes)}</span> : <span className="text-base font-semibold text-text-muted"> utilisés</span>}
          </p>
          {limitBytes && <p className="text-sm text-text-muted">{percent} % utilisé</p>}
        </div>
        {limitBytes && (
          <div className="h-2.5 w-full rounded-pill bg-[#EEEAE4] overflow-hidden">
            <div className={`h-full rounded-pill ${tone}`} style={{ width: `${Math.max(percent, 2)}%` }} />
          </div>
        )}
        {limitBytes && percent >= 100 && (
          <p className="text-sm text-[#8A2E1F]">Ton stockage est plein : tu ne peux plus importer de fichiers tant que tu n&apos;as pas libéré de la place.</p>
        )}
        {limitBytes && percent >= 80 && percent < 100 && <p className="text-sm text-[#8A5A3D]">Ton stockage sera bientôt plein.</p>}
        {plan === "BASIC" && limitBytes && percent >= 60 && (
          <p className="text-sm text-text-muted">
            Besoin de plus de place ?{" "}
            <Link href="/billing" className="underline font-semibold">
              naocast infinity
            </Link>{" "}
            inclut 50 Go.
          </p>
        )}
      </div>

      {error && <p className="text-sm text-[#8A2E1F]">{error}</p>}
      {done && <p className="rounded-xl bg-mint p-4 text-sm text-mint-ink">{done}</p>}

      {reclaimableBytes > 0 && (
        <div className="rounded-xl bg-butter p-5 flex items-center justify-between gap-4 flex-wrap">
          <div className="text-butter-ink">
            <p className="font-semibold">Tu peux libérer {formatSize(reclaimableBytes)} tout de suite</p>
            <p className="text-sm">Rushs et aperçus d&apos;épisodes dont le montage est validé, et fichiers qui ne servent plus à rien. Tes audios et tes vidéos finales restent.</p>
          </div>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => run("free", { action: "free-useless" }, `Supprimer ${formatSize(reclaimableBytes)} de fichiers devenus inutiles ? Cette action est définitive.`, "C'est fait.")}
            className="rounded-[10px] bg-primary-button px-4 py-2 text-sm font-bold text-white hover:brightness-110 transition disabled:opacity-50"
          >
            {busy === "free" ? "Suppression..." : `Libérer ${formatSize(reclaimableBytes)}`}
          </button>
        </div>
      )}

      <div className="space-y-3">
        <h2 className="font-semibold text-ink">Par épisode</h2>
        {episodes.length === 0 && <p className="text-sm text-text-muted">Aucun fichier d&apos;épisode pour le moment.</p>}
        {episodes.map((ep) => (
          <div key={ep.id} className="rounded-xl border border-border bg-white p-4 space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-semibold text-ink">{ep.label}</p>
              <p className="text-sm font-semibold text-ink">{formatSize(ep.bytes)}</p>
            </div>
            <ul className="divide-y divide-border text-sm">
              {ep.rushes.files > 0 && (
                <Row label={`Rushs (${ep.rushes.files} fichier${ep.rushes.files > 1 ? "s" : ""})`} size={ep.rushes.bytes} hint={ep.rushes.deletable ? "Montage validé : plus utiles" : "Utiles tant que le montage n'est pas validé"}>
                  {ep.rushes.deletable && (
                    <button
                      type="button"
                      className={btn}
                      disabled={!!busy}
                      onClick={() => run(`rushes-${ep.id}`, { action: "delete-rushes", episodeId: ep.id }, `Supprimer les rushs de « ${ep.label} » ? Cette action est définitive.`, "Rushs supprimés.")}
                    >
                      {busy === `rushes-${ep.id}` ? "..." : "Supprimer"}
                    </button>
                  )}
                </Row>
              )}
              {ep.finalVideo && (
                <Row label="Vidéo finale" size={ep.finalVideo.bytes} hint={ep.finalVideo.deletable ? "Tu gardes l'audio, c'est lui qui est diffusé" : "Garde-la : elle sert à extraire l'audio"}>
                  {ep.finalVideo.deletable && (
                    <button
                      type="button"
                      className={btn}
                      disabled={!!busy}
                      onClick={() =>
                        run(`video-${ep.id}`, { action: "delete-final-video", episodeId: ep.id }, `Supprimer la vidéo finale de « ${ep.label} » ? L'audio est conservé, mais la vidéo ne pourra plus être téléchargée. Cette action est définitive.`, "Vidéo supprimée.")
                      }
                    >
                      {busy === `video-${ep.id}` ? "..." : "Supprimer la vidéo"}
                    </button>
                  )}
                </Row>
              )}
              {ep.audio && <Row label="Audio" size={ep.audio.bytes} hint="À garder : c'est le fichier de ton flux" />}
              {ep.previews.bytes > 0 && <Row label="Aperçus" size={ep.previews.bytes} hint="Supprimés avec « Libérer »" />}
              {ep.other.bytes > 0 && <Row label="Autres fichiers" size={ep.other.bytes} />}
            </ul>
          </div>
        ))}
        {podcastBytes > 0 && (
          <div className="rounded-xl border border-border bg-white p-4 flex items-baseline justify-between gap-3">
            <p className="font-semibold text-ink">Fichiers du podcast <span className="font-normal text-text-muted">(pochette, génériques, médias)</span></p>
            <p className="text-sm font-semibold text-ink">{formatSize(podcastBytes)}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, size, hint, children }: { label: string; size: number; hint?: string; children?: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <div>
        <p className="text-ink">{label}</p>
        {hint && <p className="text-xs text-text-muted">{hint}</p>}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className="text-text-muted">{formatSize(size)}</span>
        {children}
      </div>
    </li>
  );
}
