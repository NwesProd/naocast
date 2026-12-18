-- Diagnostic workflow post-prod : leads du lead magnet et soumissions (publiques ou depuis l'app).
ALTER TABLE "User" ADD COLUMN "firstName" TEXT;

CREATE TABLE "Lead" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Lead_email_key" ON "Lead"("email");
ALTER TABLE "Lead" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "DiagnosticSubmission" (
  "id" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "leadId" TEXT,
  "userId" TEXT,
  "step" TEXT NOT NULL,
  "niveau" INTEGER,
  "moyenne" DOUBLE PRECISION,
  "etapesAProgresser" INTEGER,
  "data" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DiagnosticSubmission_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DiagnosticSubmission_token_key" ON "DiagnosticSubmission"("token");
CREATE INDEX "DiagnosticSubmission_kind_createdAt_idx" ON "DiagnosticSubmission"("kind", "createdAt");
CREATE INDEX "DiagnosticSubmission_userId_idx" ON "DiagnosticSubmission"("userId");
CREATE INDEX "DiagnosticSubmission_leadId_idx" ON "DiagnosticSubmission"("leadId");
ALTER TABLE "DiagnosticSubmission" ADD CONSTRAINT "DiagnosticSubmission_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DiagnosticSubmission" ADD CONSTRAINT "DiagnosticSubmission_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DiagnosticSubmission" ENABLE ROW LEVEL SECURITY;
