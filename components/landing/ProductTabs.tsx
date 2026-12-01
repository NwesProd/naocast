"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

// Onglets Prod / Post-Prod / Distri : à gauche la liste, à droite une reconstruction animée (en code, pas des captures)
// des fonctionnalités de naocast, avec des données fictives. Les onglets défilent seuls et un clic les change.
const CYCLE_MS = 13000;

const TABS = [
  {
    label: "Prod",
    badge: "bg-[#F4D9A8] text-[#6B4A0C]",
    active: "bg-[#F4D9A8]/55",
    panel: "bg-[#F4D9A8]/45",
    bar: "bg-[#6B4A0C]",
  },
  {
    label: "Post-Prod",
    badge: "bg-[#CFE3E1] text-[#0F4F4C]",
    active: "bg-[#CFE3E1]/70",
    panel: "bg-[#CFE3E1]/60",
    bar: "bg-[#0F4F4C]",
  },
  {
    label: "Distri",
    badge: "bg-[#2E7D4F] text-white",
    active: "bg-[#2E7D4F]/20",
    panel: "bg-[#2E7D4F]/15",
    bar: "bg-[#2E7D4F]",
  },
];

const CSS = `
.lp-in{opacity:0;animation:lp-in .5s ease forwards;animation-delay:var(--d,0s)}
@keyframes lp-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.lp-pop{opacity:0;animation:lp-pop .45s cubic-bezier(.2,1.4,.4,1) forwards;animation-delay:var(--d,0s)}
@keyframes lp-pop{from{opacity:0;transform:scale(.7)}to{opacity:1;transform:none}}
.lp-type{display:inline-block;vertical-align:bottom;clip-path:inset(0 100% 0 0);animation:lp-type var(--t,1.1s) steps(30,end) forwards;animation-delay:var(--d,0s)}
@keyframes lp-type{to{clip-path:inset(0 0 0 0)}}
.lp-out{animation:lp-out .3s ease forwards;animation-delay:var(--d,0s)}
@keyframes lp-out{to{opacity:0;visibility:hidden}}
.lp-hl{animation:lp-hl .4s ease forwards;animation-delay:var(--d,0s)}
@keyframes lp-hl{to{background-color:#DCEAF8}}
.lp-ring{animation:lp-ring .35s ease forwards;animation-delay:var(--d,0s)}
@keyframes lp-ring{to{box-shadow:0 0 0 2px #E85A2A;background-color:#FFF6F0}}
.lp-ok{animation:lp-ok .35s ease forwards;animation-delay:var(--d,0s)}
@keyframes lp-ok{to{background-color:#2E7D4F;border-color:#2E7D4F}}
.lp-tap{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:9999px;border:3px solid #E85A2A;background:rgba(232,90,42,.18);opacity:0;pointer-events:none;animation:lp-tap .9s ease-out forwards;animation-delay:var(--d,0s)}
@keyframes lp-tap{0%{opacity:0;transform:scale(.4)}25%{opacity:1}100%{opacity:0;transform:scale(1.7)}}
.lp-fill{width:0;animation:lp-fill var(--t,1.2s) ease-out forwards;animation-delay:var(--d,0s)}
@keyframes lp-fill{to{width:100%}}
.lp-progress{transform-origin:left;transform:scaleX(0);animation:lp-progress ${CYCLE_MS}ms linear forwards}
@keyframes lp-progress{to{transform:scaleX(1)}}
@media (prefers-reduced-motion:reduce){
  .lp-in,.lp-pop{opacity:1;animation:none}
  .lp-type{clip-path:none;animation:none}
  .lp-tap{display:none}
  .lp-fill{width:100%;animation:none}
  .lp-progress{animation:none;transform:none}
}
`;

function d(seconds: number, extra?: Record<string, string>): CSSProperties {
  return { ["--d" as string]: `${seconds}s`, ...(extra ?? {}) } as CSSProperties;
}

function Card({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={`relative rounded-[14px] border border-border bg-white p-3.5 text-[13px] leading-snug text-text ${className}`}>
      <p className="mb-2 font-display text-[13px] font-bold text-ink">{title}</p>
      {children}
    </div>
  );
}

function Tap({ at, delay }: { at: string; delay: number }) {
  return <span className="lp-tap" style={{ ...d(delay), ...cssPos(at) }} aria-hidden="true" />;
}

function cssPos(at: string): CSSProperties {
  const [left, top] = at.split(" ");
  return { left, top };
}

// Apparaît à `appear` puis disparaît à `leave` (secondes) : sert aux éléments qui changent d'état.
function inOut(appear: number, leave: number): CSSProperties {
  return { animationName: "lp-in, lp-out", animationDuration: ".5s, .3s", animationDelay: `${appear}s, ${leave}s`, animationFillMode: "forwards, forwards" };
}

function Box({ at }: { at: number }) {
  return (
    <span className="lp-ok flex h-4 w-4 items-center justify-center rounded-[4px] border border-border bg-white text-[10px] font-bold text-white" style={d(at)}>
      ✓
    </span>
  );
}

function ProdScene() {
  const pill = "rounded-full border border-border px-2.5 py-1 text-[12px] font-semibold text-ink";
  return (
    <div className="space-y-3">
      <Card title="Script">
        <p className="font-display text-[13px] font-bold text-ink">Introduction</p>
        <p className="mt-1"><span className="lp-type" style={d(0.3, { ["--t" as string]: "1.1s" })}>Accueillir l&apos;auditeur et présenter l&apos;invitée.</span></p>
        <p className="lp-in mt-2 font-display text-[13px] font-bold text-ink" style={d(1.5)}>Les questions</p>
        <p className="mt-1"><span className="lp-type" style={d(1.8, { ["--t" as string]: "1s" })}>Pourquoi se lancer dans le podcast ?</span></p>
        <p className="mt-1"><span className="lp-type" style={d(2.9, { ["--t" as string]: "1.1s" })}>Quelle méthode pour gagner du temps ?</span></p>
        <div className="relative mt-3 h-8">
          <span className="lp-out absolute inset-y-0 right-0 flex items-center rounded-[8px] bg-[#E85A2A] px-3 text-[12px] font-bold text-white" style={d(4.6)}>Valider mon script</span>
          <span className="lp-in absolute inset-y-0 right-0 flex items-center rounded-[8px] bg-accent-teal px-3 text-[12px] font-bold text-white" style={d(4.7)}>✓ Script validé</span>
          <Tap at="88% 50%" delay={4.3} />
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card title="Invités">
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-full bg-[#DCEAF8] px-2.5 py-1 font-semibold text-[#1F4E79]">Léa Martin ✓</span>
            <span className="lp-pop rounded-full bg-[#DCEAF8] px-2.5 py-1 font-semibold text-[#1F4E79]" style={d(6.0)}>Karim Benali ✓</span>
          </div>
          <p className="mt-2.5 text-text-muted">Pool d&apos;invités</p>
          <div className="relative mt-1 flex items-center justify-between rounded-[8px] bg-[#DCEAF8]/60 px-2.5 py-1.5 lp-out" style={d(6.0)}>
            <span>Karim Benali <span className="text-text-muted">· audio, montage</span></span>
            <span className="text-[14px] font-bold text-ink">+</span>
            <Tap at="93% 50%" delay={5.6} />
          </div>
          <div className="mt-1 flex items-center justify-between rounded-[8px] bg-[#DCEAF8]/60 px-2.5 py-1.5">
            <span>Sophie Laurent <span className="text-text-muted">· marketing</span></span>
            <span className="text-[14px] font-bold text-ink">+</span>
          </div>
        </Card>
        <Card title="Tournage">
          <div className="grid">
            <div className="lp-out [grid-area:1/1]" style={d(9.1)}>
              <div className="flex gap-1.5">
                <span className={`${pill} lp-ring relative`} style={d(6.9)}>Studio<Tap at="50% 50%" delay={6.6} /></span>
                <span className={pill}>Chez moi</span>
                <span className={pill}>En visio</span>
              </div>
              <div className="relative mt-2.5 space-y-1.5">
                <div className="flex items-center justify-between"><span>Léa Martin</span><span className="relative flex items-center gap-1.5 text-text-muted">Prévenu <Box at={7.7} /><Tap at="calc(100% - 8px) 50%" delay={7.4} /></span></div>
                <div className="flex items-center justify-between"><span>Karim Benali</span><span className="relative flex items-center gap-1.5 text-text-muted">Prévenu <Box at={8.2} /><Tap at="calc(100% - 8px) 50%" delay={7.9} /></span></div>
              </div>
              <div className="relative mt-3">
                <span className="relative inline-flex rounded-[8px] bg-[#E85A2A] px-3 py-1.5 font-bold text-white">Lancer le jour J<Tap at="50% 50%" delay={8.8} /></span>
              </div>
            </div>
            <div className="lp-in [grid-area:1/1] bg-white" style={d(9.2)}>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[#8A2E1F]"><span className="h-2 w-2 rounded-full bg-[#E85A2A]" />Enregistrement</span>
                <span className="relative inline-block h-6 w-12 font-display text-lg font-bold text-ink">
                  <span className="lp-in absolute inset-0" style={inOut(9.3, 10.4)}>00:02</span>
                  <span className="lp-in absolute inset-0" style={inOut(10.5, 11.4)}>00:07</span>
                  <span className="lp-in absolute inset-0" style={d(11.5)}>00:12</span>
                </span>
              </div>
              <div className="mt-2 flex gap-1.5">
                <span className="rounded-full bg-[#DDEFE3] px-2.5 py-1 font-semibold text-[#2E7D4F]">1. Intro ✓</span>
                <span className="rounded-full bg-[#DCEAF8] px-2.5 py-1 font-semibold text-[#1F4E79]">2. Les questions</span>
              </div>
              <div className="relative mt-2.5 flex items-center justify-between">
                <span className="lp-in font-semibold text-ink" style={d(12.1)}>Repères (1) · 00:12</span>
                <span className="relative rounded-[8px] bg-[#E85A2A] px-2.5 py-1 font-bold text-white">
                  Repère
                  <Tap at="50% 50%" delay={11.6} />
                </span>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function PostProdScene() {
  const options = ["Monteur naocast", "Mon monteur", "Monter avec Claude"];
  const btn = "rounded-[8px] border border-border bg-white px-2.5 py-1 text-[12px] font-semibold text-ink";
  return (
    <div className="space-y-3">
      <Card title="Montage">
        <div className="relative mb-2.5 rounded-[8px] bg-[#F4F1EC] px-2.5 py-2 lp-in" style={d(0.3)}>
          <div className="flex items-center justify-between">
            <span className="font-semibold text-ink">episode-1-enregistrement.mp4</span>
            <span className="text-text-muted">45:12 · 2,2 Go</span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white">
            <div className="lp-fill h-full rounded-full bg-[#2E7D4F]" style={d(0.6, { ["--t" as string]: "1.2s" })} />
          </div>
          <Tap at="50% 50%" delay={0.1} />
        </div>
        <p className="lp-in mb-1.5 font-semibold text-ink" style={d(1.8)}>Comment veux-tu monter cet épisode ?</p>
        <div className="relative grid grid-cols-3 gap-2">
          {options.map((o, i) => (
            <div key={o} className={`lp-in rounded-[10px] border border-border px-2 py-2 ${i === 2 ? "lp-ring" : ""}`} style={d(1.9, i === 2 ? { animationName: "lp-in, lp-ring", animationDuration: ".5s, .35s", animationDelay: "1.9s, 3.0s", animationFillMode: "forwards, forwards" } : {})}>
              <p className="font-semibold text-ink">{o}</p>
            </div>
          ))}
          <Tap at="84% 50%" delay={2.7} />
        </div>
        <div className="relative mt-3 flex h-8 items-center justify-between">
          <div className="lp-in flex gap-1.5" style={d(5.4)}>
            <span className={btn}>Télécharger la vidéo</span>
            <span className={btn}>Télécharger l&apos;audio</span>
          </div>
          <div className="relative h-8 w-[130px]">
            <span className="lp-out absolute inset-y-0 right-0 flex items-center rounded-[8px] bg-[#E85A2A] px-3 text-[12px] font-bold text-white" style={d(4.9)}>Valider le montage</span>
            <span className="lp-in absolute inset-y-0 right-0 flex items-center rounded-[8px] bg-accent-teal px-3 text-[12px] font-bold text-white" style={d(5.0)}>✓ Montage validé</span>
            <Tap at="80% 50%" delay={4.6} />
          </div>
        </div>
      </Card>
      <Card title="Transcript">
        <div className="relative mb-2 flex h-8 items-center justify-between">
          <span className="relative h-8 w-[150px]">
            <span className="lp-out absolute inset-y-0 left-0 flex items-center rounded-[8px] bg-[#E85A2A] px-3 text-[12px] font-bold text-white" style={d(6.7)}>Générer le transcript</span>
            <span className="lp-in absolute inset-y-0 left-0 flex items-center text-text-muted lp-out" style={{ ...d(6.8), animationName: "lp-in, lp-out", animationDuration: ".5s, .3s", animationDelay: "6.8s, 8.0s", animationFillMode: "forwards, forwards" }}>Transcription en cours…</span>
            <span className="lp-in absolute inset-y-0 left-0 flex items-center font-semibold text-[#2E7D4F]" style={d(8.1)}>✓ Transcript prêt</span>
            <Tap at="30% 50%" delay={6.4} />
          </span>
          <span className="lp-in relative flex gap-1.5" style={d(10.4)}>
            <span className={btn}>Copier</span>
            <span className={btn}>.txt</span>
            <Tap at="22% 50%" delay={11.0} />
          </span>
        </div>
        {[
          ["0:00", "Bienvenue dans Le Podcast Démo, aujourd'hui on parle de lancer son podcast en solo."],
          ["0:11", "Merci pour l'invitation, je suis ravie d'être là."],
          ["0:15", "Léa, qu'est-ce qui t'a poussée à te lancer dans le podcast ?"],
        ].map(([t, text], i) => (
          <p key={t} className="lp-in mt-1.5 first:mt-0" style={d(8.4 + i * 0.7)}>
            <span className="mr-1.5 text-text-muted">{t}</span>
            {text}
          </p>
        ))}
      </Card>
    </div>
  );
}

function DistriScene() {
  const lines = ["Léa, qu'est-ce qui t'a poussée à te lancer dans le podcast ?", "J'avais besoin d'un format pour approfondir mes sujets sans être limitée par les réseaux sociaux."];
  const clip = (
    <div className="rounded-[8px] border border-border bg-white px-2 py-1.5">
      <p className="font-semibold text-ink">Pourquoi se lancer dans le podcast</p>
      <p className="text-text-muted">0:15 à 0:27</p>
    </div>
  );
  return (
    <div className="space-y-3">
      <Card title="Extraits">
        <div className="space-y-1">
          {lines.map((l, i) => (
            <p key={l} className="lp-hl relative rounded-[6px] px-1.5 py-1" style={d(1.0 + i * 0.8)}>
              <span className="mr-1.5 text-text-muted">{i === 0 ? "0:15" : "0:21"}</span>
              {l}
              {i === 0 && <Tap at="40% 50%" delay={0.7} />}
              {i === 1 && <Tap at="55% 50%" delay={1.5} />}
            </p>
          ))}
        </div>
        <div className="relative mt-2.5 flex items-center gap-2">
          <span className="flex h-8 flex-1 items-center rounded-[8px] border border-border px-2.5 font-semibold text-ink">
            <span className="lp-type" style={d(2.4, { ["--t" as string]: "1.2s" })}>Pourquoi se lancer dans le podcast</span>
          </span>
          <span className="relative rounded-[8px] bg-[#E85A2A] px-3 py-2 font-bold text-white">
            Ajouter aux extraits
            <Tap at="50% 50%" delay={3.8} />
          </span>
        </div>
        <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-[10px] bg-[#F4F1EC] p-2">
          <div>
            <p className="mb-1 font-semibold text-ink">Idées</p>
            <div className="lp-in" style={inOut(4.2, 5.6)}>{clip}</div>
          </div>
          <div>
            <p className="mb-1 font-semibold text-ink">À monter</p>
            <div className="lp-in" style={inOut(5.7, 7.1)}>{clip}</div>
          </div>
          <div>
            <p className="mb-1 font-semibold text-ink">Prêts</p>
            <div className="lp-in" style={d(7.2)}>{clip}</div>
          </div>
        </div>
      </Card>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card title="Miniature">
          <div className="flex items-end gap-2">
            <div className="relative aspect-square w-[44%] rounded-[8px] border border-dashed border-border">
              <span className="lp-out absolute inset-0 flex items-center justify-center text-center text-[11px] text-text-muted" style={d(8.3)}>Importer une image</span>
              <span className="lp-pop absolute inset-0 flex items-center justify-center rounded-[8px] bg-[#F4D9A8] text-center font-display text-[11px] font-bold text-[#6B4A0C]" style={d(8.4)}>Pochette audio</span>
              <Tap at="50% 50%" delay={8.0} />
            </div>
            <div className="relative aspect-video flex-1 rounded-[8px] border border-dashed border-border">
              <span className="lp-out absolute inset-0 flex items-center justify-center text-center text-[11px] text-text-muted" style={d(8.9)}>Importer une image</span>
              <span className="lp-pop absolute inset-0 flex items-center justify-center rounded-[8px] bg-[#CFE3E1] text-center font-display text-[10px] font-bold text-[#0F4F4C]" style={d(9.0)}>Minia Youtube</span>
              <Tap at="50% 50%" delay={8.6} />
            </div>
          </div>
        </Card>
        <Card title="Diffusion">
          <p className="min-h-[34px] rounded-[8px] border border-border px-2 py-1.5 text-text">
            <span className="lp-type" style={d(9.6, { ["--t" as string]: "1.4s" })}>Léa raconte comment elle a lancé son podcast en solo.</span>
          </p>
          <div className="relative mt-2 flex items-center justify-between">
            <span className="relative inline-flex">
              <span className="lp-out rounded-[8px] bg-[#E85A2A] px-3 py-1.5 font-bold text-white" style={d(11.3)}>Publier maintenant</span>
              <span className="lp-in absolute inset-0 flex items-center rounded-[8px] bg-[#2E7D4F] px-3 font-bold text-white" style={d(11.4)}>✓ Publié</span>
              <Tap at="50% 50%" delay={11.0} />
            </span>
            <span className="flex gap-1">
              {["Spotify", "Apple", "Deezer"].map((p, i) => (
                <span key={p} className="lp-in rounded-full bg-[#DDEFE3] px-2 py-0.5 text-[10px] font-semibold text-[#2E7D4F]" style={d(11.6 + i * 0.3)}>{p}</span>
              ))}
            </span>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function ProductTabs() {
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setActive((a) => (a + 1) % TABS.length), CYCLE_MS);
    return () => clearTimeout(t);
  }, [active]);

  const tab = TABS[active];

  return (
    <div>
      <style>{CSS}</style>
      <div className="mx-auto w-fit max-w-full">
        <div role="tablist" aria-label="Les étapes de ton épisode" className="flex flex-wrap justify-center gap-1 rounded-pill border border-border bg-white p-1">
          {TABS.map((t, i) => {
            const on = i === active;
            return (
              <button
                key={t.label}
                role="tab"
                aria-selected={on}
                type="button"
                onClick={() => setActive(i)}
                className={`rounded-pill px-5 py-2 text-sm font-semibold transition sm:px-7 ${on ? t.badge : "text-text-muted hover:text-ink"}`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="relative mt-3 h-0.5 w-full bg-border" aria-hidden="true">
          <span key={active} className={`lp-progress absolute inset-0 ${tab.bar}`} />
        </div>
      </div>
      <div className={`mx-auto mt-8 max-w-3xl rounded-[24px] p-4 sm:p-8 ${tab.panel}`}>
        <div key={active} role="tabpanel" className="flex min-h-[440px] items-center">
          <div className="w-full">
            {active === 0 && <ProdScene />}
            {active === 1 && <PostProdScene />}
            {active === 2 && <DistriScene />}
          </div>
        </div>
      </div>
    </div>
  );
}
