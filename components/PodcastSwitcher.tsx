"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

// Sélecteur de podcast en haut de la barre latérale : le nom du podcast actif ouvre un menu pour passer à un autre
// podcast, ouvrir les paramètres du podcast ou en créer un nouveau (forfaits avec multi-podcast).
export interface SwitcherPodcast {
  id: string;
  title: string;
  coverUrl: string | null;
}

function Cover({ podcast }: { podcast: SwitcherPodcast }) {
  const cls = "h-6 w-6 shrink-0 rounded";
  return podcast.coverUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- fichier utilisateur servi dynamiquement (local ou signé), pas un asset buildé
    <img src={podcast.coverUrl} alt="" className={`${cls} object-cover`} />
  ) : (
    <span className={`${cls} flex items-center justify-center bg-peach-ink/20 text-[11px] font-bold`}>{podcast.title.slice(0, 1).toUpperCase()}</span>
  );
}

export function PodcastSwitcher({
  podcasts,
  activeId,
  canCreate,
  onSettingsPage,
}: {
  podcasts: SwitcherPodcast[];
  activeId: string;
  canCreate: boolean;
  onSettingsPage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const active = podcasts.find((p) => p.id === activeId) ?? podcasts[0];

  // Fermeture au clic à l'extérieur ou sur Échap.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!active) return null;

  async function post(url: string, body: object) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Impossible de faire ce changement.");
    return data;
  }

  // Rechargement complet : l'épisode sélectionné dans la barre latérale appartenait à l'autre podcast.
  async function choose(id: string) {
    if (id === activeId) {
      setOpen(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await post("/api/podcasts/active", { podcastId: id });
      try {
        window.localStorage.removeItem("podko:selectedEpisodeId");
      } catch {
        // sans importance
      }
      window.location.assign("/podcast/dashboard");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await post("/api/podcasts", { title: title.trim() });
      try {
        window.localStorage.removeItem("podko:selectedEpisodeId");
      } catch {
        // sans importance
      }
      window.location.assign("/podcast");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={active.title}
        className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm font-semibold ${
          onSettingsPage ? "bg-primary-button text-white" : "text-peach-ink hover:bg-white/40"
        }`}
      >
        <Cover podcast={active} />
        <span className="line-clamp-2 flex-1 break-words leading-tight">{active.title}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" className={`shrink-0 transition ${open ? "rotate-180" : ""}`}>
          <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <div role="menu" className="absolute left-0 right-0 z-30 mt-1 rounded-xl border border-border bg-white p-1.5 text-sm shadow-lg">
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wide text-text-muted">Mes podcasts</p>
          {podcasts.map((p) => (
            <button
              key={p.id}
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => choose(p.id)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-ink hover:bg-[#FAF8F5] disabled:opacity-50"
            >
              <Cover podcast={p} />
              <span className="line-clamp-2 flex-1 break-words font-medium leading-tight">{p.title}</span>
              {p.id === activeId && (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-label="Podcast affiché" className="shrink-0 text-accent-teal">
                  <path d="M5 13l4 4L19 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          ))}

          <div className="my-1.5 border-t border-border" />

          <Link href="/podcast" role="menuitem" onClick={() => setOpen(false)} className="block rounded-lg px-2.5 py-2 text-ink hover:bg-[#FAF8F5]">
            Paramètres du podcast
          </Link>

          {creating ? (
            <form onSubmit={create} className="space-y-2 rounded-lg bg-[#FAF8F5] p-2.5">
              <label className="block text-xs font-semibold text-ink" htmlFor="new-podcast-title">
                Nom du nouveau podcast
              </label>
              <input
                id="new-podcast-title"
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
                placeholder="Ex. Mon deuxième podcast"
                className="w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-sm"
              />
              <div className="flex items-center gap-2">
                <button type="submit" disabled={busy || !title.trim()} className="rounded-pill bg-primary-button px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50">
                  {busy ? "Création..." : "Créer"}
                </button>
                <button type="button" onClick={() => setCreating(false)} className="text-xs text-text-muted underline">
                  Annuler
                </button>
              </div>
            </form>
          ) : canCreate ? (
            <button type="button" role="menuitem" onClick={() => setCreating(true)} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left font-semibold text-primary-button hover:bg-[#FAF8F5]">
              <span aria-hidden="true">+</span> Créer un nouveau podcast
            </button>
          ) : (
            <Link href="/billing" role="menuitem" onClick={() => setOpen(false)} className="block rounded-lg px-2.5 py-2 hover:bg-[#FAF8F5]">
              <span className="block font-semibold text-ink">+ Créer un nouveau podcast</span>
              <span className="block text-xs text-text-muted">Plusieurs podcasts : naocast infinity</span>
            </Link>
          )}

          {error && <p className="px-2.5 py-1.5 text-xs text-[#8A2E1F]">{error}</p>}
        </div>
      )}
    </div>
  );
}
