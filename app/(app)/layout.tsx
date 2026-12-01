import { activePodcastWhere } from "@/lib/podcastScope";
import { redirect } from "next/navigation";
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
  // Compte neuf dont la carte n'est pas encore enregistrée : naocast reste fermé, seule la page Abonnement s'affiche.
  if (user?.paymentPending) {
    const pathname = (await headers()).get("x-pathname") ?? "";
    if (pathname && !pathname.startsWith("/billing")) redirect("/billing");
    return (
      <div className="min-h-screen bg-background">
        <header className="mx-auto flex max-w-4xl items-center justify-between px-6 py-5">
          <span className="font-display text-2xl font-bold text-ink">naocast.</span>
          <form
            action={async () => {
              "use server";
              await signOut({ redirect: false });
              redirect("/login");
            }}
          >
            <button className="text-sm font-semibold text-text-muted hover:text-ink">Déconnexion</button>
          </form>
        </header>
        <div className="mx-auto w-full max-w-4xl">{children}</div>
      </div>
    );
  }
  const checklist = podcast
    ? await prisma.checklistItem.findMany({ where: { podcastId: podcast.id }, orderBy: { createdAt: "asc" }, select: { id: true, text: true, done: true } })
    : null;
  const usage = session?.user ? await getEpisodeUsage(session.user.id) : null;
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
