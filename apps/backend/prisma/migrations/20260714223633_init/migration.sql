-- CreateTable
CREATE TABLE "Guild" (
    "id" SERIAL NOT NULL,
    "wclId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "serverSlug" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "faction" TEXT,
    "trackingStatus" TEXT NOT NULL DEFAULT 'pending',
    "lastFetchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Guild_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Player" (
    "id" SERIAL NOT NULL,
    "wclId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "classSlug" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Player_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tier" (
    "id" SERIAL NOT NULL,
    "wclZoneId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "expansion" TEXT,
    "sortOrder" INTEGER NOT NULL,

    CONSTRAINT "Tier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" SERIAL NOT NULL,
    "playerId" INTEGER NOT NULL,
    "guildId" INTEGER NOT NULL,
    "tierId" INTEGER NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Parse" (
    "id" SERIAL NOT NULL,
    "playerId" INTEGER NOT NULL,
    "guildId" INTEGER NOT NULL,
    "tierId" INTEGER NOT NULL,
    "encounterId" INTEGER NOT NULL,
    "encounterName" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "specName" TEXT,
    "metric" TEXT NOT NULL,
    "percentile" DOUBLE PRECISION,
    "rankPercentile" DOUBLE PRECISION,
    "amount" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Parse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProgressPull" (
    "id" SERIAL NOT NULL,
    "guildId" INTEGER NOT NULL,
    "tierId" INTEGER NOT NULL,
    "encounterId" INTEGER NOT NULL,
    "encounterName" TEXT NOT NULL,
    "difficulty" INTEGER NOT NULL,
    "reportCode" TEXT NOT NULL,
    "fightId" INTEGER NOT NULL,
    "startTime" BIGINT NOT NULL,

    CONSTRAINT "ProgressPull_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PullPresence" (
    "id" SERIAL NOT NULL,
    "pullId" INTEGER NOT NULL,
    "playerId" INTEGER NOT NULL,

    CONSTRAINT "PullPresence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PullDeath" (
    "id" SERIAL NOT NULL,
    "pullId" INTEGER NOT NULL,
    "playerId" INTEGER NOT NULL,
    "deathTime" BIGINT NOT NULL,
    "deathOrder" INTEGER NOT NULL,

    CONSTRAINT "PullDeath_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackfillJob" (
    "id" SERIAL NOT NULL,
    "guildId" INTEGER NOT NULL,
    "tierId" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BackfillJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Guild_wclId_key" ON "Guild"("wclId");

-- CreateIndex
CREATE UNIQUE INDEX "Player_wclId_key" ON "Player"("wclId");

-- CreateIndex
CREATE UNIQUE INDEX "Tier_wclZoneId_key" ON "Tier"("wclZoneId");

-- CreateIndex
CREATE INDEX "Membership_guildId_tierId_idx" ON "Membership"("guildId", "tierId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_playerId_guildId_tierId_key" ON "Membership"("playerId", "guildId", "tierId");

-- CreateIndex
CREATE INDEX "Parse_tierId_metric_percentile_idx" ON "Parse"("tierId", "metric", "percentile");

-- CreateIndex
CREATE UNIQUE INDEX "Parse_playerId_tierId_encounterId_difficulty_specName_metri_key" ON "Parse"("playerId", "tierId", "encounterId", "difficulty", "specName", "metric");

-- CreateIndex
CREATE INDEX "ProgressPull_guildId_tierId_encounterId_idx" ON "ProgressPull"("guildId", "tierId", "encounterId");

-- CreateIndex
CREATE UNIQUE INDEX "ProgressPull_reportCode_fightId_key" ON "ProgressPull"("reportCode", "fightId");

-- CreateIndex
CREATE INDEX "PullPresence_playerId_idx" ON "PullPresence"("playerId");

-- CreateIndex
CREATE UNIQUE INDEX "PullPresence_pullId_playerId_key" ON "PullPresence"("pullId", "playerId");

-- CreateIndex
CREATE INDEX "PullDeath_pullId_deathOrder_idx" ON "PullDeath"("pullId", "deathOrder");

-- CreateIndex
CREATE INDEX "PullDeath_playerId_idx" ON "PullDeath"("playerId");

-- CreateIndex
CREATE INDEX "BackfillJob_status_idx" ON "BackfillJob"("status");

-- CreateIndex
CREATE UNIQUE INDEX "BackfillJob_guildId_tierId_key" ON "BackfillJob"("guildId", "tierId");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "Tier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parse" ADD CONSTRAINT "Parse_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parse" ADD CONSTRAINT "Parse_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Parse" ADD CONSTRAINT "Parse_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "Tier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressPull" ADD CONSTRAINT "ProgressPull_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressPull" ADD CONSTRAINT "ProgressPull_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "Tier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullPresence" ADD CONSTRAINT "PullPresence_pullId_fkey" FOREIGN KEY ("pullId") REFERENCES "ProgressPull"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullPresence" ADD CONSTRAINT "PullPresence_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullDeath" ADD CONSTRAINT "PullDeath_pullId_fkey" FOREIGN KEY ("pullId") REFERENCES "ProgressPull"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PullDeath" ADD CONSTRAINT "PullDeath_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BackfillJob" ADD CONSTRAINT "BackfillJob_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "Guild"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
