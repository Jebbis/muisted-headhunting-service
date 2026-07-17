-- DropIndex
DROP INDEX "Player_name_server_key";

-- DropIndex
DROP INDEX "ProgressPull_reportCode_fightId_key";

-- AlterTable
ALTER TABLE "Player" ALTER COLUMN "server" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ProgressPull" ADD COLUMN     "deathCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "presenceCount" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "Player_name_key" ON "Player"("name");

-- CreateIndex
CREATE INDEX "ProgressPull_encounterId_startTime_idx" ON "ProgressPull"("encounterId", "startTime");

