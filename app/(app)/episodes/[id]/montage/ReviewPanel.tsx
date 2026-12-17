"use client";

import { useEffect, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { timecode } from "@/lib/timecode";

export interface ReviewData {
  number: number;
  status: "PENDING_REVIEW" | "CHANGES_REQUESTED" | "ACCEPTED";
  note: string | null;
  editorEmail: string;
  reviewedAt: string | null;
  comments: { id: string; atMs: number; text: string }[];
}

const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

// Relecture d'une version déposée par le monteur : commentaires à un instant précis de la vidéo (comme sur frame.io),
// renvoyés au monteur par e-mail. Tant que les commentaires ne sont pas renvoyés, il ne peut pas redéposer ; une fois
// renvoyés, il peut déposer la version suivante.
export function ReviewPanel({ episodeId, review, validated, videoRef }: { episodeId: string; review: ReviewData; validated: boolean; videoRef: RefObject<HTMLVideoElement | null> }) {
  const router = useRouter();
  const [liveMs, setLiveMs] = useState(0);
  const [pinned, setPinned] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = review.status === "PENDING_REVIEW" && !validated;

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onTime = () => setLiveMs(Math.round(video.currentTime * 1000));
    video.addEventListener("timeupdate", onTime);
    return () => video.removeEventListener("timeupdate", onTime);
  }, [videoRef]);

  const shownMs = pinned ?? liveMs;

  async function call(url: string, init: RequestInit): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, init);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Action impossible.");
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const ok = await call(`/api/episodes/${episodeId}/review/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ atMs: shownMs, text: text.trim() }),
    });
    if (ok) {
      setText("");
      setPinned(null);
    }
  }

  function seek(ms: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = ms / 1000;
    video.pause();
    video.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  const count = review.comments.length;

  return (
    <div className="space-y-3 rounded-lg bg-[#FAFAF8] p-4">
      <h3 className="text-sm font-semibold text-ink">Retours à ton monteur · version {review.number}</h3>

      {review.note && (
        <div className="rounded-md bg-butter p-3">
          <p className="text-xs font-semibold text-butter-ink/70">Note de ton monteur</p>
          <p className="mt-0.5 whitespace-pre-wrap text-sm text-butter-ink">{review.note}</p>
        </div>
      )}

      {open && (
        <form onSubmit={addComment} className="space-y-2">
          <p className="text-xs text-text-muted">
            Mets la vidéo sur l&apos;instant voulu, puis écris ton commentaire : il sera rattaché à ce moment précis.
          </p>
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 rounded-md bg-white px-2 py-2 text-center text-sm font-bold tabular-nums text-primary-button border border-border">{timecode(shownMs)}</span>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => {
                videoRef.current?.pause();
                setPinned(Math.round((videoRef.current?.currentTime ?? 0) * 1000));
              }}
              onBlur={() => {
                if (!text.trim()) setPinned(null);
              }}
              maxLength={2000}
              placeholder="Ex. Couper le silence, remonter la musique..."
              aria-label="Commentaire"
              className="min-w-0 flex-1 rounded-md border border-border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-button/30"
            />
            <button type="submit" disabled={busy || !text.trim()} className="rounded-[10px] bg-primary-button px-3.5 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50">
              Ajouter
            </button>
          </div>
        </form>
      )}

      {count > 0 ? (
        <ul className="divide-y divide-border rounded-md border border-border bg-white text-sm">
          {review.comments.map((c) => (
            <li key={c.id} className="flex items-start gap-3 px-3 py-2">
              <button type="button" onClick={() => seek(c.atMs)} title="Aller à cet instant" className="w-14 shrink-0 text-left font-bold tabular-nums text-primary-button underline-offset-2 hover:underline">
                {timecode(c.atMs)}
              </button>
              <span className="min-w-0 flex-1 whitespace-pre-wrap text-ink">{c.text}</span>
              {open && (
                <button type="button" disabled={busy} onClick={() => call(`/api/episodes/${episodeId}/review/comments/${c.id}`, { method: "DELETE" })} className="shrink-0 text-xs text-[#8A2E1F] underline">
                  Supprimer
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        open && <p className="text-xs text-text-muted">Aucun commentaire pour l&apos;instant.</p>
      )}

      {open && (
        <div className="space-y-1">
          <button
            type="button"
            disabled={busy || count === 0}
            onClick={() => call(`/api/episodes/${episodeId}/review/send-back`, { method: "POST" })}
            className="rounded-[10px] border border-primary-button bg-white px-4 py-2 text-sm font-semibold text-primary-button transition hover:bg-peach/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "..." : count > 0 ? `Renvoyer ${count} commentaire${count > 1 ? "s" : ""} au monteur` : "Renvoyer au monteur"}
          </button>
          <p className="text-xs text-text-muted">
            {review.editorEmail} les reçoit par e-mail et peut alors déposer la version {review.number + 1}. Sans commentaires renvoyés, il ne peut pas redéposer. Si le montage te convient, valide-le plus bas.
          </p>
        </div>
      )}

      {review.status === "CHANGES_REQUESTED" && !validated && (
        <p className="rounded-md bg-mint p-3 text-sm text-mint-ink">
          Commentaires envoyés à {review.editorEmail}
          {review.reviewedAt ? ` le ${dateFmt.format(new Date(review.reviewedAt))}` : ""}. Il peut maintenant déposer la version {review.number + 1} : tu seras prévenu par e-mail.
        </p>
      )}

      {error && <p className="text-sm text-[#8A2E1F]">{error}</p>}
    </div>
  );
}
