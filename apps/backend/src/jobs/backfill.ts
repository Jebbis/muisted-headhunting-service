// Backfill worker (start.md §4/§9). Continuously drains "pending" guilds into real data:
// for each pending guild, runs ingestDeaths + ingestParses for every tracked tier, then marks
// the guild "active". Rate-limit-aware: before starting a guild it checks the WCL budget and,
// if below RATE_LIMIT_FLOOR, sleeps until the hourly reset before continuing. The 429/5xx
// retry in wclRequest is the safety net for mid-guild spikes.
//
// Runs as a PERSISTENT loop so guilds added at runtime (via POST /api/guilds) are picked up
// without a restart. Gated by BACKFILL_ENABLED; also runnable once via `npm run backfill`.

import { prisma } from "../db.js";
import { env } from "../env.js";
import { getRateLimitData, logRateLimit } from "../wcl/client.js";
import { ingestDeaths, ingestParses } from "../wcl/ingest.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let running = false; // guard against double-start
let stopRequested = false;

export function stopBackfill(): void {
  stopRequested = true;
}

// Block until the WCL budget is above the floor (sleeps through the hourly reset if needed).
async function waitForBudget(): Promise<void> {
  for (;;) {
    const rl = await getRateLimitData();
    const remaining = rl.limitPerHour - rl.pointsSpentThisHour;
    if (remaining >= env.RATE_LIMIT_FLOOR) return;
    const waitMs = Math.max(5_000, (rl.pointsResetIn + 5) * 1000);
    console.log(
      `[backfill] budget ${remaining} < floor ${env.RATE_LIMIT_FLOOR} — sleeping ${Math.round(waitMs / 1000)}s until reset`,
    );
    await sleep(waitMs);
  }
}

// Backfill a single guild across all tracked tiers. Marks active/error. Never throws.
export async function backfillGuild(guildId: number, wclId: number, name: string): Promise<void> {
  try {
    await prisma.guild.update({ where: { id: guildId }, data: { trackingStatus: "fetching" } });
    for (const zoneId of env.TRACKED_ZONE_IDS) {
      await waitForBudget();
      console.log(`[backfill] ${name} (id ${wclId}) zone ${zoneId}: deaths…`);
      await ingestDeaths(wclId, zoneId);
      await waitForBudget();
      console.log(`[backfill] ${name} zone ${zoneId}: parses…`);
      await ingestParses(wclId, zoneId);
    }
    await prisma.guild.update({ where: { id: guildId }, data: { trackingStatus: "active" } });
    console.log(`[backfill] ${name}: done (active)`);
  } catch (err) {
    console.error(`[backfill] ${name}: FAILED —`, (err as Error).message);
    await prisma.guild
      .update({ where: { id: guildId }, data: { trackingStatus: "error" } })
      .catch(() => {});
  }
}

// Drain all currently-pending guilds once (oldest first). Returns how many were processed.
export async function drainPending(): Promise<number> {
  let count = 0;
  for (;;) {
    if (stopRequested) break;
    const guild = await prisma.guild.findFirst({
      where: { trackingStatus: "pending" },
      orderBy: { createdAt: "asc" },
    });
    if (!guild) break;
    await backfillGuild(guild.id, guild.wclId, guild.name);
    count += 1;
  }
  return count;
}

// Persistent loop: drain, then idle-poll for new pending guilds. For in-process use.
export async function startBackfillWorker(): Promise<void> {
  if (running) return;
  running = true;
  stopRequested = false;
  console.log("[backfill] worker started");
  logRateLimit("backfill-start", await getRateLimitData());

  while (!stopRequested) {
    try {
      const n = await drainPending();
      if (n > 0) console.log(`[backfill] drained ${n} guild(s)`);
    } catch (err) {
      console.error("[backfill] loop error:", (err as Error).message);
    }
    // idle wait before checking for newly-added pending guilds
    await sleep(env.BACKFILL_POLL_SECONDS * 1000);
  }
  running = false;
  console.log("[backfill] worker stopped");
}
