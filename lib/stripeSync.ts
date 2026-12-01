import type Stripe from "stripe";
import { prisma } from "@/lib/db";
import { stripe, planKeyToPlan, type PaidPlanKey } from "@/lib/stripe";

// Active le forfait d'un utilisateur à partir d'une session Checkout terminée (carte enregistrée, essai programmé ou
// achat payé). Appelée par le webhook Stripe ET par la page de confirmation au retour du paiement, pour que naocast
// s'ouvre tout de suite sans attendre le webhook. Retourne faux si la session ne concerne pas un forfait.
export async function applyCheckoutSession(session: Stripe.Checkout.Session): Promise<boolean> {
  const userId = session.metadata?.userId || session.client_reference_id;
  const planKey = session.metadata?.planKey as PaidPlanKey | undefined;
  if (!userId || !planKey) return false;

  const plan = planKeyToPlan(planKey);
  const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;

  let currentPeriodEnd: Date | undefined;
  let status = "active";
  if (subscriptionId) {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    currentPeriodEnd = new Date(subscription.items.data[0].current_period_end * 1000);
    status = subscription.status; // "trialing" pendant l'essai de 7 jours
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      plan,
      stripeCustomerId: typeof session.customer === "string" ? session.customer : session.customer?.id,
      stripeSubscriptionId: subscriptionId || null,
      subscriptionStatus: status,
      currentPeriodEnd: currentPeriodEnd ?? null,
      paymentPending: false,
    },
  });
  return true;
}
