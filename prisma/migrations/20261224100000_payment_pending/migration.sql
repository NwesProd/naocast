-- Compte neuf en attente de carte bancaire (essai gratuit) : naocast reste fermé tant que Stripe n'a pas confirmé.
ALTER TABLE "User" ADD COLUMN "paymentPending" BOOLEAN NOT NULL DEFAULT false;
