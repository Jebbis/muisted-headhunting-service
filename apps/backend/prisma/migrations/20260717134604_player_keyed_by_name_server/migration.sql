-- DropIndex
DROP INDEX "Player_wclId_key";

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "region" TEXT,
ADD COLUMN     "server" TEXT NOT NULL,
ALTER COLUMN "wclId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Player_name_server_key" ON "Player"("name", "server");

