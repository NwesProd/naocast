-- Multi-podcast : un compte peut avoir plusieurs podcasts (forfaits infinity et lifetime).
-- L'unicité du propriétaire disparaît, remplacée par un index simple ; le podcast affiché est mémorisé sur l'utilisateur.
DROP INDEX "Podcast_userId_key";
CREATE INDEX "Podcast_userId_idx" ON "Podcast"("userId");
ALTER TABLE "User" ADD COLUMN "activePodcastId" TEXT;
