"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

export interface DiagnosticUser {
  prenom: string;
  email: string;
}

// Affiche le diagnostic dans une iframe isolée (sandbox sans allow-same-origin : pas de cookies, pas de session) et fait
// le pont avec naocast par postMessage : le document demande, cette page appelle l'API. Seuls les messages venant de CETTE
// iframe (même fenêtre, origine opaque « null ») sont traités.
export interface DiagnosticRestore {
  // État du diagnostic à rouvrir (page des résultats) et données enregistrées correspondantes.
  state: { fn: string; em: string; i: number; ans: Record<string, string>; view: "res" };
  data: unknown;
}

export function DiagnosticFrame({
  context,
  user,
  signupUrl,
  restore = null,
}: {
  context: "public" | "app";
  user: DiagnosticUser | null;
  signupUrl: string | null;
  restore?: DiagnosticRestore | null;
}) {
  const router = useRouter();
  const frameRef = useRef<HTMLIFrameElement>(null);
  // Origine de la page (inconnue côté serveur) : l'iframe ne se charge qu'une fois montée.
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => null);
  const src = origin ? `/api/embed/workflow?host=${encodeURIComponent(origin)}` : null;
  const [height, setHeight] = useState(640);

  useEffect(() => {
    function reply(id: string, body: { result?: unknown; error?: string }) {
      // Origine de l'iframe opaque : seul « * » est possible, la fenêtre cible est déjà vérifiée.
      frameRef.current?.contentWindow?.postMessage({ naocast: 1, id, ...body }, "*");
    }
    async function onMessage(e: MessageEvent) {
      if (e.source !== frameRef.current?.contentWindow || e.origin !== "null") return;
      const m = e.data as { naocast?: number; id?: string; type?: string; payload?: unknown; height?: number } | null;
      if (!m || m.naocast !== 1) return;
      if (m.type === "height" && typeof m.height === "number") {
        setHeight(Math.max(400, Math.min(m.height, 20000)));
        return;
      }
      if (typeof m.id !== "string") return;
      if (m.type === "init") {
        reply(m.id, { result: { context, user, signupUrl, restore: restore?.state ?? null, lastData: restore?.data ?? null } });
        return;
      }
      if (m.type === "submit") {
        try {
          const res = await fetch("/api/diagnostics/workflow-post-prod/submit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(m.payload),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Envoi impossible.");
          reply(m.id, { result: data });
          if (context === "app" && (m.payload as { step?: string })?.step === "result") router.refresh();
        } catch (err) {
          reply(m.id, { error: (err as Error).message });
        }
        return;
      }
      reply(m.id, { error: "Requête inconnue." });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [context, user, signupUrl, restore, router]);

  if (!src) return <div style={{ height }} />;
  return (
    <iframe
      ref={frameRef}
      src={src}
      title="Diagnostic workflow post-prod"
      sandbox="allow-scripts allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox"
      style={{ width: "100%", height, border: 0, display: "block" }}
    />
  );
}
