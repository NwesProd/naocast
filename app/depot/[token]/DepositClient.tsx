"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { uploadDepositDirect } from "@/lib/directUpload";

// Formulaire de dépôt du monteur : une note pour le podcasteur (facultative) et la vidéo montée.
export function DepositClient({ token, versionNumber }: { token: string; versionNumber: number }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [percent, setPercent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function send() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setPercent(0);
    try {
      const direct = await uploadDepositDirect(token, file, note, (sent) => setPercent(Math.round((sent / file.size) * 100)));
      if (direct === null) {
        const form = new FormData();
        form.append("note", note);
        form.append("file", file);
        const res = await fetch(`/api/depot/${encodeURIComponent(token)}`, { method: "POST", body: form });
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "Échec du dépôt du fichier.");
      }
      setDone(true);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section className="rounded-xl bg-mint p-5">
        <p className="font-semibold text-mint-ink">Version {versionNumber} déposée, merci !</p>
        <p className="mt-1 text-sm text-mint-muted">Le podcasteur est prévenu par e-mail.</p>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-white p-5">
      <h2 className="text-sm font-semibold text-ink">Déposer la version {versionNumber}</h2>
      <div className="space-y-1">
        <label htmlFor="note" className="block text-sm font-medium text-ink">
          Note pour le podcasteur <span className="font-normal text-text-muted">(facultatif)</span>
        </label>
        <textarea
          id="note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={5000}
          placeholder="Ce que tu as fait, ce qui reste à voir, une question..."
          className="w-full rounded-md border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-button/30"
        />
      </div>
      <div className="space-y-1">
        <label className="inline-block cursor-pointer rounded-pill border border-border bg-white px-3 py-1.5 text-xs font-semibold transition hover:bg-[#FAFAF8]">
          {file ? "Changer de fichier" : "Choisir la vidéo montée"}
          <input type="file" accept="video/*" className="hidden" disabled={busy} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {file && <p className="text-xs text-text-muted">{file.name}</p>}
      </div>
      {error && <p className="text-sm text-[#8A2E1F]">{error}</p>}
      <button
        type="button"
        onClick={send}
        disabled={!file || busy}
        className="rounded-[10px] bg-primary-button px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? `Envoi... ${percent}%` : "Envoyer le montage"}
      </button>
    </section>
  );
}
