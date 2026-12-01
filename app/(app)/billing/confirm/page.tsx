import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { stripe } from "@/lib/stripe";
import { applyCheckoutSession } from "@/lib/stripeSync";

// Retour de Stripe Checkout : on vérifie auprès de Stripe que la carte est bien enregistrée (essai programmé) ou que
// le paiement est passé, on active le forfait, puis on ouvre naocast. Sans confirmation, l'utilisateur reste sur la page
// Abonnement : naocast ne s'ouvre jamais sur un simple retour d'URL.
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ session_id?: string; welcome?: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const { session_id, welcome } = await searchParams;

  let confirmed = false;
  if (session_id) {
    try {
      const checkout = await stripe.checkout.sessions.retrieve(session_id);
      const owner = checkout.metadata?.userId || checkout.client_reference_id;
      const done = checkout.status === "complete" && (checkout.payment_status === "paid" || checkout.payment_status === "no_payment_required");
      if (owner === session.user.id && done) confirmed = await applyCheckoutSession(checkout);
    } catch (err) {
      console.error("[billing/confirm] vérification Stripe impossible:", (err as Error).message);
    }
  }

  redirect(confirmed ? (welcome ? "/podcast?welcome=1" : "/billing?checkout=success") : "/billing?checkout=pending");
}
