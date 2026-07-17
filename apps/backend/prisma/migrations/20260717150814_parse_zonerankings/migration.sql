-- DropIndex
DROP INDEX "Parse_playerId_tierId_encounterId_difficulty_specName_metri_key";

-- DropIndex
DROP INDEX "Parse_tierId_metric_percentile_idx";

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "bestAvg" DOUBLE PRECISION,
ADD COLUMN     "medianAvg" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Parse" DROP COLUMN "amount",
DROP COLUMN "percentile",
DROP COLUMN "rankPercentile",
ADD COLUMN     "bestAmount" DOUBLE PRECISION,
ADD COLUMN     "bestPercent" DOUBLE PRECISION,
ADD COLUMN     "medianPercent" DOUBLE PRECISION,
ADD COLUMN     "totalKills" INTEGER NOT NULL DEFAULT 0,
DROP COLUMN "difficulty",
ADD COLUMN     "difficulty" INTEGER NOT NULL;

-- CreateIndex
CREATE INDEX "Parse_tierId_bestPercent_idx" ON "Parse"("tierId", "bestPercent");

-- CreateIndex
CREATE UNIQUE INDEX "Parse_playerId_tierId_encounterId_key" ON "Parse"("playerId", "tierId", "encounterId");

