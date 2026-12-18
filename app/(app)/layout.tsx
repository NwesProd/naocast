import { activePodcastWhere } from "@/lib/podcastScope";
import { redirect } from "next/navigation";
import Link from "next/link";
import { TRIAL_DAYS } from "@/lib/offers";
import { headers } from "next/headers";
import { auth, signOut } from "@/auth";
import { prisma } from "@/lib/db";
import { getSignedDownloadUrl } from "@/lib/storage";
import { getEpisodeUsage } from "@/lib/entitlements";
import { getStorageStatus } from "@/lib/storageQuota";
import { listPodcasts } from "@/lib/podcastScope";
import { PLAN_MULTI_PODCAST } from "@/lib/plan";
import { SidebarNav } from "@/components/SidebarNav";
import { FeedbackWidget } from "@/components/FeedbackWidget";
import { ChecklistPanel } from "@/components/ChecklistPanel";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();

  const podcast = session?.user
    ? await prisma.podcast.findFirst({ where: await activePodcastWhere(session.user.id), select: { id: true, title: true, coverKey: true } })
    : null;
  const user = session?.user
    ? await prisma.user.findUnique({ where: { id: session.user.id }, select: { plan: true, extraModules: true, paymentPending: true } })
    : null;
  // Compte sans essai démarré (créé depuis le diagnostic, ou inscription dont la carte n'est pas enregistrée) : seuls
  // « Mon podcast », « Mon diagnostic » et l'abonnement s'ouvrent, tout le reste est verrouillé avec un encart pour démarrer l'essai.
  if (user?.paymentPending) {
    const pathname = (await headers()).get("x-pathname") ?? "";
    const allowed = ["/billing", "/podcast/dashboard", "/podcast/diagnostic"];
    if (pathname && !allowed.some((p) => pathname === p || pathname.startsWith(`${p}/`))) redirect("/podcast/dashboard");
    return (
      <div className="min-h-screen bg-background">
        <header className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-6 py-5">
          <span className="font-display text-2xl font-bold text-ink">naocast.</span>
          <nav className="flex items-center gap-5 text-sm font-semibold text-ink">
            <Link href="/podcast/dashboard" className="hover:underline">Mon podcast</Link>
            <Link href="/podcast/diagnostic" className="hover:underline">Mon workflow</Link>
            <form
              action={async () => {
                "use server";
                await signOut({ redirect: false });
                redirect("/login");
              }}
            >
              <button className="text-text-muted hover:text-ink">Déconnexion</button>
            </form>
          </nav>
        </header>
        <div className="mx-auto w-full max-w-4xl px-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[20px] bg-butter p-5 text-butter-ink">
            <div>
              <p className="font-display text-xl font-bold">Ton compte est gratuit</p>
              <p className="text-sm">Les modules de naocast sont verrouillés tant que ton essai n&apos;a pas démarré.</p>
            </div>
            <Link href="/billing" className="rounded-[10px] bg-primary-button px-[22px] py-3 text-[19px] font-bold text-white transition hover:brightness-110">
              Démarrer mon essai de {TRIAL_DAYS} jours
            </Link>
          </div>
        </div>
        <div className="mx-auto w-full max-w-4xl">{children}</div>
      </div>
    );
  }
  const checklist = podcast
    ? await prisma.checklistItem.findMany({ where: { podcastId: podcast.id }, orderBy: { createdAt: "asc" }, select: { id: true, text: true, done: true } })
    : null;
  const usage = session?.user ? await getEpisodeUsage(session.user.id) : null;
  const lastDiagnostic = session?.user
    ? await prisma.diagnosticSubmission.findFirst({ where: { userId: session.user.id, kind: "workflow-post-prod", step: "result", niveau: { not: null } }, orderBy: { createdAt: "desc" }, select: { niveau: true, etapesAProgresser: true } })
    : null;
  // Jauge de stockage : un rapport vieux de 5 minutes suffit à l'affichage (le blocage des envois, lui, relit de façon plus fraîche).
  const storageStatus = session?.user ? await getStorageStatus(session.user.id, 5 * 60 * 1000).catch(() => null) : null;
  // Tous les podcasts du compte pour le sélecteur (couverture signée), le podcast actif en premier repère.
  const allPodcasts = session?.user ? await listPodcasts(session.user.id) : [];
  const switcherPodcasts = await Promise.all(
    allPodcasts.map(async (p) => ({ id: p.id, title: p.title, coverUrl: p.coverKey ? await getSignedDownloadUrl(p.coverKey) : null }))
  );
  const podcastHeader = podcast
    ? { title: podcast.title, coverUrl: podcast.coverKey ? await getSignedDownloadUrl(podcast.coverKey) : null }
    : null;

  return (
    <div className="flex min-h-screen">
      <aside className="w-56 shrink-0 bg-peach-sidebar flex flex-col h-screen sticky top-0 overflow-hidden pt-4">
        <SidebarNav
          podcastHeader={podcastHeader}
          podcasts={switcherPodcasts}
          activePodcastId={podcast?.id ?? null}
          canCreatePodcast={PLAN_MULTI_PODCAST[user?.plan ?? "FREE"]}
          plan={user?.plan ?? "FREE"}
          extraModules={user?.extraModules ?? []}
          workflowLevel={lastDiagnostic?.niveau ?? null}
          workflowMaxed={lastDiagnostic?.niveau === 3 && lastDiagnostic.etapesAProgresser === 0}
          usage={usage ?? { plan: "FREE", planLabel: "naocast free", used: 0, limit: 1, periodLabel: "au total" }}
          storage={storageStatus ? { usedBytes: storageStatus.usedBytes, limitBytes: storageStatus.limitBytes } : null}
        />
        {session?.user && (
          <form
            action={async () => {
              "use server";
              // Sans redirection de NextAuth (calculée à partir de NEXTAUTH_URL) : on reste sur le domaine courant, utile dans le cadre du back office nwes.
              await signOut({ redirect: false });
              redirect("/login");
            }}
            className="px-3 pb-5 shrink-0"
          >
            <button className="w-full text-left rounded-md px-3 py-2 text-sm text-peach-muted hover:text-peach-ink">
              Déconnexion
            </button>
          </form>
        )}
        <p className="px-3 pb-4 text-[11px] text-peach-muted/60 shrink-0">From Naoned with 🧡</p>
      </aside>
      <div className="min-w-0 flex-1 bg-background">
        <div className="mx-auto w-full max-w-[1200px]">{children}</div>
      </div>
      {checklist && <ChecklistPanel initial={checklist} />}
      {session?.user && <FeedbackWidget />}
    </div>
  );
}
