"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { ClaudeMark } from "@/components/landing/ClaudeMark";

// Chat Claude animé : la question s'écrit, Claude utilise naocast, les étapes passent de la roue au coche, puis la réponse.
// Les quatre demandes défilent seules ; un clic sur une suggestion lance celle-ci. Données fictives.
const CYCLE_MS = 9000;

type Prompt = { suggestion: string; ask: string; steps: string[]; reply: string };

const PROMPTS: Prompt[] = [
  {
    suggestion: "Préparer les questions pour ton prochain invité",
    ask: "Prépare les questions pour mon prochain invité.",
    steps: ["Fiche de Léa Martin lue", "Script de l'épisode relu", "8 questions ajoutées au script"],
    reply: "C'est dans ton script, à relire avant le tournage.",
  },
  {
    suggestion: "Retrouver le moment où ton invité parle de ses débuts",
    ask: "Retrouve le moment où Léa parle de ses débuts.",
    steps: ["Transcript parcouru", "Passage trouvé à 0:15", "Extrait ajouté aux idées"],
    reply: "À 0:15, Léa explique pourquoi elle s'est lancée. Je l'ai gardé en idée d'extrait.",
  },
  {
    suggestion: "Écrire la description YouTube de l'épisode",
    ask: "Écris la description YouTube de l'épisode.",
    steps: ["Transcript et script lus", "Description rédigée", "Enregistrée dans Diffusion"],
    reply: "Elle est prête dans l'onglet Diffusion, sans rien publier.",
  },
  {
    suggestion: "Relancer les invités qui n'ont pas partagé",
    ask: "Relance les invités qui n'ont pas partagé l'épisode.",
    steps: ["Invités de l'épisode listés", "Messages de relance rédigés", "Un message par invité, à envoyer"],
    reply: "Les messages sont prêts. Tu les envoies quand tu veux.",
  },
];

const CSS = `
.lc-in{opacity:0;animation:lc-in .45s ease forwards;animation-delay:var(--d,0s)}
@keyframes lc-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
.lc-out{animation:lc-out .2s ease forwards;animation-delay:var(--d,0s)}
@keyframes lc-out{to{opacity:0;visibility:hidden}}
.lc-type{display:inline-block;vertical-align:bottom;clip-path:inset(0 100% 0 0);animation:lc-type var(--t,1.6s) steps(34,end) forwards;animation-delay:var(--d,0s)}
@keyframes lc-type{to{clip-path:inset(0 0 0 0)}}
.lc-spin{width:14px;height:14px;border-radius:9999px;border:2px solid #E4DFD8;border-top-color:#57524B;animation:lc-rot .8s linear infinite}
@keyframes lc-rot{to{transform:rotate(360deg)}}
.lc-progress{transform-origin:left;transform:scaleX(0);animation:lc-progress ${CYCLE_MS}ms linear forwards}
@keyframes lc-progress{to{transform:scaleX(1)}}
@media (prefers-reduced-motion:reduce){
  .lc-in{opacity:1;animation:none}
  .lc-type{clip-path:none;animation:none}
  .lc-spin{display:none}
  .lc-progress{animation:none;transform:none}
}
`;

function d(seconds: number, extra?: Record<string, string>): CSSProperties {
  return { ["--d" as string]: `${seconds}s`, ...(extra ?? {}) } as CSSProperties;
}

function Check() {
  return (
    <span className="flex h-[14px] w-[14px] items-center justify-center rounded-full bg-[#2E7D4F] text-[9px] font-bold text-white">✓</span>
  );
}

function Conversation({ prompt }: { prompt: Prompt }) {
  const typeDur = 1.6;
  const stepStart = 3.0;
  return (
    <div className="space-y-3">
      <div className="rounded-[14px] bg-[#F4F1EC] px-3.5 py-2.5 text-[14px] text-ink">
        <span className="lc-type" style={d(0.2, { ["--t" as string]: `${typeDur}s` })}>« {prompt.ask} »</span>
      </div>
      <div className="lc-in flex w-fit items-center gap-1.5 rounded-full bg-[#F4F1EC] px-2.5 py-1 text-[11px] text-text-muted" style={d(2.1)}>
        <ClaudeMark className="h-3 w-3" />
        Utilisation de naocast
      </div>
      <ul className="space-y-2">
        {prompt.steps.map((step, i) => {
          const t = stepStart + i * 1.2;
          return (
            <li key={step} className="lc-in relative flex items-center gap-2.5 text-[14px] text-ink" style={d(t)}>
              <span className="relative h-[14px] w-[14px] shrink-0">
                <span className="lc-spin lc-out absolute inset-0" style={d(t + 0.9)} />
                <span className="lc-in absolute inset-0" style={d(t + 0.95)}>
                  <Check />
                </span>
              </span>
              {step}
            </li>
          );
        })}
      </ul>
      <p className="lc-in text-[14px] text-text" style={d(stepStart + prompt.steps.length * 1.2 + 0.3)}>
        {prompt.reply}
      </p>
    </div>
  );
}

export function ClaudeChat() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setActive((a) => (a + 1) % PROMPTS.length), CYCLE_MS);
    return () => clearTimeout(t);
  }, [active]);

  return (
    <div className="mt-10">
      <style>{CSS}</style>
      <div className="mx-auto max-w-xl overflow-hidden rounded-[20px] border border-border bg-white">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <ClaudeMark className="h-4 w-4" />
          <span className="text-sm font-semibold text-ink">Claude</span>
        </div>
        <div key={active} className="min-h-[300px] p-4 sm:p-5">
          <Conversation prompt={PROMPTS[active]} />
        </div>
        <div className="h-0.5 w-full bg-border" aria-hidden="true">
          <div key={active} className="lc-progress h-full bg-[#D97757]" />
        </div>
      </div>
      <div className="mx-auto mt-6 flex max-w-3xl flex-wrap justify-center gap-2">
        {PROMPTS.map((p, i) => (
          <button
            key={p.suggestion}
            type="button"
            onClick={() => setActive(i)}
            aria-pressed={i === active}
            className={`rounded-pill border px-4 py-2 text-sm font-semibold transition ${i === active ? "border-[#D97757] bg-[#FBEFE9] text-ink" : "border-border bg-white text-text hover:text-ink"}`}
          >
            {p.suggestion} <span aria-hidden="true">→</span>
          </button>
        ))}
      </div>
    </div>
  );
}
