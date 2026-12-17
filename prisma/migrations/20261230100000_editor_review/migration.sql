-- Dépôt du montage par le monteur (lien privé) et relecture avec commentaires au timecode.
CREATE TYPE "EditorDeliveryStatus" AS ENUM ('PENDING_REVIEW', 'CHANGES_REQUESTED', 'ACCEPTED');

CREATE TABLE "EditorLink" (
  "id" TEXT NOT NULL,
  "episodeId" TEXT NOT NULL,
  "editorEmail" TEXT NOT NULL,
  "notes" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EditorLink_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EditorLink_episodeId_idx" ON "EditorLink"("episodeId");
ALTER TABLE "EditorLink" ADD CONSTRAINT "EditorLink_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EditorLink" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "EditorDelivery" (
  "id" TEXT NOT NULL,
  "episodeId" TEXT NOT NULL,
  "linkId" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "storageKey" TEXT NOT NULL,
  "filename" TEXT NOT NULL,
  "note" TEXT,
  "status" "EditorDeliveryStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "EditorDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "EditorDelivery_episodeId_number_key" ON "EditorDelivery"("episodeId", "number");
CREATE INDEX "EditorDelivery_episodeId_createdAt_idx" ON "EditorDelivery"("episodeId", "createdAt");
ALTER TABLE "EditorDelivery" ADD CONSTRAINT "EditorDelivery_episodeId_fkey" FOREIGN KEY ("episodeId") REFERENCES "Episode"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EditorDelivery" ADD CONSTRAINT "EditorDelivery_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "EditorLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EditorDelivery" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "ReviewComment" (
  "id" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "atMs" INTEGER NOT NULL,
  "text" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReviewComment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReviewComment_deliveryId_atMs_idx" ON "ReviewComment"("deliveryId", "atMs");
ALTER TABLE "ReviewComment" ADD CONSTRAINT "ReviewComment_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "EditorDelivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReviewComment" ENABLE ROW LEVEL SECURITY;
