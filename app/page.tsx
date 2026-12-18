import { redirect } from "next/navigation";
import { headers } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import { auth } from "@/auth";
import { TRIAL_DAYS } from "@/lib/offers";
import { Pricing } from "@/components/landing/Pricing";
import { ProductTabs } from "@/components/landing/ProductTabs";
import { ClaudeChat } from "@/components/landing/ClaudeChat";
import { ClaudeMark } from "@/components/landing/ClaudeMark";

export const metadata: Metadata = {
  title: "naocast. Le second cerveau de ton podcast",
  description: "Claude connaît ton podcast par cœur et devient ton podcast manager. Prépare, monte et diffuse chaque épisode au même endroit. 7 jours gratuits.",
};

const FAQ = [
  { q: "J'ai déjà Ausha et Acast, ça sert à quoi ?", a: "Naocast peut remplacer ton hébergeur : il héberge ton audio et le diffuse sur Spotify, Apple Podcasts et Deezer. Il réunit aussi tout ce qui entoure l'épisode (script, invités, tournage, montage, transcript, extraits, miniature) et se branche à Claude, qui connaît ton podcast. Tu peux migrer ton flux actuel quand tu veux." },
  { q: "Mon podcast actuel peut-il être migré chez naocast ?", a: "Oui. Tu importes ton flux actuel, tu vérifies que la transition est faite puis tu publies en un clic. Tu trouveras un tuto directement dans ton espace naocast." },
  { q: "À quoi sert le connecteur Claude ?", a: "Claude devient ton agent IA podcast manager. Il sait tout sur ton podcast et ses épisodes. Il peut te conseiller, te guider, rédiger, proposer, effectuer des tâches de lecture et d'écriture directement dans naocast. Inscris-toi sur naocast. infinity pour suivre les lives d'Amandine et installer ta Podcast Factory." },
  { q: "Il me faut un abonnement Claude ?", a: "Pour utiliser le connecteur Claude : oui. Naocast fonctionne aussi très bien seul." },
  { q: "Puis-je résilier quand je veux ?", a: "Oui, en 1 clic depuis ton espace, sans engagement. L'abonnement s'arrête à la fin de la période en cours." },
];

export default async function Home() {
  const session = await auth();
  if (session?.user) redirect("/podcast/dashboard");

  // Les domaines dédiés (back office, app embarquée) n'affichent pas la landing : connexion directe.
  const h = await headers();
  const host = (h.get("x-forwarded-host") || h.get("host") || "").toLowerCase();
  if ([process.env.ADMIN_HOST, process.env.EMBED_HOST].some((d) => d && d.toLowerCase() === host)) redirect("/login");

  const cta = "inline-block rounded-[10px] bg-primary-button px-[22px] py-3 text-[19px] font-bold text-white transition hover:brightness-110";

  return (
    <div className="bg-background text-text">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <span className="font-display text-2xl font-bold text-ink">naocast.</span>
        <nav className="flex items-center gap-5 text-sm font-semibold">
          <a href="#tarifs" className="hidden text-text-muted hover:text-ink sm:block">Tarifs</a>
          <Link href="/login" className="text-ink hover:underline">Connexion</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-16 pt-10 text-center">
        <span className="rounded-pill bg-butter px-4 py-1.5 text-xs font-semibold text-butter-ink">{TRIAL_DAYS} jours d&apos;essai gratuit, sans engagement</span>
        <h1 className="mx-auto mt-6 max-w-5xl text-balance font-display text-4xl font-bold leading-tight text-ink sm:text-6xl">Le second cerveau<br />de ton podcast.</h1>
        <p className="mx-auto mt-5 max-w-3xl text-balance text-lg">Branche Claude et fais grandir ton média avec un assistant qui connaît tout par cœur.</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
          <Link href="/signup?plan=basic" className={cta}>Essayer {TRIAL_DAYS} jours gratuitement</Link>
          <Link href="/diagnostic" className="rounded-[10px] border border-border px-[22px] py-3 text-[19px] font-bold text-ink transition hover:bg-peach">Faire le diagnostic de mon workflow</Link>
          <a href="#tarifs" className="text-sm font-semibold text-ink underline">Voir les tarifs</a>
        </div>

        <div className="mx-auto mt-14 grid max-w-5xl grid-cols-1 gap-4 text-left md:grid-cols-3">
          <div className="rounded-[20px] bg-peach p-6 text-peach-ink">
            <p className="font-display text-4xl font-bold">8 modules</p>
            <p className="mt-1 text-sm text-peach-muted">pour suivre chaque épisode, du script à la diffusion</p>
          </div>
          <div className="rounded-[20px] bg-mint p-6 text-mint-ink">
            <p className="font-display text-4xl font-bold">1 clic</p>
            <p className="mt-1 text-sm text-mint-muted">pour diffuser sur Spotify, Apple Podcasts et Deezer</p>
          </div>
          <div className="rounded-[20px] bg-butter p-6 text-butter-ink">
            <p className="flex items-center gap-3 font-display text-4xl font-bold">
              <ClaudeMark className="h-9 w-9 shrink-0" />
              Claude
            </p>
            <p className="mt-1 text-sm">Claude connaît ton podcast par cœur et devient ton podcast manager.</p>
          </div>
        </div>
      </section>

      <section id="parcours" className="mx-auto max-w-6xl px-6 py-16">
        <ProductTabs />
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-[24px] bg-sky p-8 text-sky-ink">
            <p className="w-fit rounded-pill bg-ink px-3.5 py-1.5 text-xs font-semibold text-white">Connecteur Claude</p>
            <h2 className="mt-4 font-display text-3xl font-bold">Claude connaît ton épisode</h2>
            <p className="mt-3">Il lit ton transcript, propose des extraits avec leur passage, écrit tes descriptions, suit ta checklist et la date de ton tournage.</p>
          </div>
          <div className="rounded-[24px] bg-peach p-8 text-peach-ink">
            <p className="w-fit rounded-pill bg-ink px-3.5 py-1.5 text-xs font-semibold text-white">Diffusion et statistiques</p>
            <h2 className="mt-4 font-display text-3xl font-bold">Disponible partout en audio</h2>
            <p className="mt-3">Naocast devient ton hébergeur : diffuse en un clic sur les meilleures plateformes audio (Spotify, Deezer, Apple Podcasts).</p>
          </div>
        </div>
      </section>

      <section id="modules" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="flex items-center justify-center gap-3 text-center font-display text-3xl font-bold text-ink">
          <ClaudeMark className="h-8 w-8 shrink-0" />
          Claude : ton podcast manager.
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-balance text-center">Branche ton IA pour documenter tes connaissances, brainstormer, trouver des réponses, automatiser des tâches répétitives.</p>
        <ClaudeChat />
      </section>

      <section id="tarifs" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-center font-display text-3xl font-bold text-ink">Teste naocast. gratuitement</h2>
        <p className="mx-auto mb-8 mt-3 max-w-xl text-center">Sans engagement.</p>
        <Pricing />
      </section>

      <section id="faq" className="mx-auto max-w-3xl px-6 py-16">
        <h2 className="text-center font-display text-3xl font-bold text-ink">Questions fréquentes</h2>
        <div className="mt-8 space-y-3">
          {FAQ.map((f) => (
            <details key={f.q} className="group rounded-[16px] bg-peach p-5 text-peach-ink">
              <summary className="cursor-pointer list-none font-display text-lg font-bold">{f.q}</summary>
              <p className="mt-2 text-sm text-peach-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 pb-20">
        <div className="rounded-[24px] bg-mint p-10 text-center text-mint-ink">
          <h2 className="font-display text-3xl font-bold">Ton prochain épisode mérite mieux que 4 onglets et un Google Doc.</h2>
          <Link href="/signup?plan=basic" className={`${cta} mt-6`}>Essayer {TRIAL_DAYS} jours gratuitement</Link>
        </div>
      </section>

      <footer className="border-t border-border py-8 text-center text-sm text-text-muted">
        naocast. · <Link href="/login" className="underline">Connexion</Link>
      </footer>
    </div>
  );
}
