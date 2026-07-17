-- CreateTable
CREATE TABLE "BossProgress" (
    "id" SERIAL NOT NULL,
    "guildId" INTEGER NOT NULL,
    "tierId" INTEGER NOT NULL,
    "encounterId" INTEGER NOT NULL,
    "killed" BOOLEAN NOT NULL DEFAULT false,
    "deathsCaptured" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BossProgress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BossProgress_guildId_tierId_idx" ON "BossProgress"("guildId", "tierId");

-- CreateIndex
CREATE UNIQUE INDEX "BossProgress_guildId_tierId_encounterId_key" ON "BossProgress"("guildId", "tierId", "encounterId");

-- AddForeignKey
ALTER TABLE "BossProgress" ADD CONSTRAINT "BossProgress_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

