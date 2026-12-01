import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getStorageStatus } from "@/lib/storageQuota";
import { getStorageOverview } from "@/lib/storageManage";
import { PLAN_LABELS } from "@/lib/plan";
import { StorageManager } from "./StorageManager";

// « Gérer mon stockage » : jauge du forfait, recommandations et suppression des fichiers devenus inutiles.
export default async function StoragePage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const [status, overview] = await Promise.all([getStorageStatus(session.user.id, 0), getStorageOverview(session.user.id)]);

  return (
    <main className="p-8 w-full space-y-6">
      <div>
        <h1 className="text-2xl font-bold mb-1">Gérer mon stockage</h1>
        <p className="text-sm text-text-muted">
          {PLAN_LABELS[status.plan]} : les fichiers de tes épisodes (rushs, vidéos, audio, miniatures) comptent dans ton stockage. L&apos;audio de tes épisodes diffusés reste toujours.
        </p>
      </div>
      <StorageManager
        plan={status.plan}
        usedBytes={overview.usedBytes}
        limitBytes={status.limitBytes}
        reclaimableBytes={overview.reclaimableBytes}
        podcastBytes={overview.podcastBytes}
        episodes={overview.episodes}
      />
      <p className="text-xs text-text-muted">
        La pochette, les génériques et les médias du podcast se gèrent dans{" "}
        <Link href="/podcast" className="underline">
          Mon podcast
        </Link>
        .
      </p>
    </main>
  );
}
