import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { getEpisodeUsage } from "@/lib/entitlements";
import { BillingClient } from "./BillingClient";

// Page "Abonnement" : forfait actuel + quota, et les 4 forfaits naocast.
// pour souscrire/changer (cf. lib/plan.ts pour le détail de chacun).
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { checkout } = await searchParams;

  const [usage, user] = await Promise.all([
    getEpisodeUsage(session.user.id),
    prisma.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { plan: true, stripeCustomerId: true, subscriptionStatus: true, currentPeriodEnd: true, paymentPending: true } }),
  ]);

  return (
    <main className="p-8 w-full">
      <h1 className="text-2xl font-bold mb-1">{user.paymentPending ? "Choisis ton forfait" : "Abonnement"}</h1>
      <p className="text-sm text-text-muted mb-6">
        {user.paymentPending
          ? "Ta carte est demandée maintenant, mais rien n'est débité pendant 7 jours. naocast s'ouvre dès qu'elle est enregistrée, et tu résilies en un clic."
          : "Choisissez le forfait adapté à votre rythme de publication."}
      </p>

      <BillingClient
        usage={usage}
        hasStripeCustomer={!!user.stripeCustomerId}
        subscriptionStatus={user.subscriptionStatus}
        currentPeriodEnd={user.currentPeriodEnd ? user.currentPeriodEnd.toISOString() : null}
        paymentPending={user.paymentPending}
        notice={checkout === "cancel" || checkout === "pending" || checkout === "success" ? checkout : null}
      />
    </main>
  );
}
