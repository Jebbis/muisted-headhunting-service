-- AlterTable
ALTER TABLE "Tier" ADD COLUMN     "tracked" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Encounter" (
    "id" SERIAL NOT NULL,
    "wclId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "tierId" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Encounter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Encounter_wclId_key" ON "Encounter"("wclId");

-- CreateIndex
CREATE INDEX "Encounter_tierId_idx" ON "Encounter"("tierId");

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "Tier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
