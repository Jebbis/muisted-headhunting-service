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
import { syncTrackedTiers } from "../wcl/tiers.js";
import { refreshGuild } from "./shared.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let running = false; // guard against double-start
let stopRequested = false;

export function stopBackfill(): void {
  stopRequested = true;
}

// Drain all currently-pending guilds once (oldest first). Returns how many were processed.
export async function drainPending(): Promise<number> {
  let count = 0;
  let tiersSynced = false;
  for (;;) {
    if (stopRequested) break;
    const guild = await prisma.guild.findFirst({
      where: { trackingStatus: "pending" },
      orderBy: { createdAt: "asc" },
    });
    if (!guild) break;
    // Ensure the tier catalog (zones + encounters) exists before the first ingest — a fresh
    // deploy has an empty Tier table, and ingestion requires it. Sync once per drain pass.
    if (!tiersSynced) {
      await syncTrackedTiers();
      tiersSynced = true;
    }
    await refreshGuild(guild.id, guild.wclId, guild.name, "backfill");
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
