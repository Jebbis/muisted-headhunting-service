// Daily scheduler (start.md §4/§9 M5). On the FETCH_CRON interval, refreshes every ACTIVE
// guild across all tracked tiers (deaths + parses). Boss-lock keeps cleared-boss deaths cheap;
// parses always refresh so farm-clear improvements stay current. Rate-limit-aware via the
// shared waitForBudget floor (coordinates with the backfill worker).
//
// In-process, gated by SCHEDULER_ENABLED. Also runnable once via `npm run refresh`.
import cron from "node-cron";
import { prisma } from "../db.js";
import { env } from "../env.js";
import { getRateLimitData, logRateLimit } from "../wcl/client.js";
import { syncTrackedTiers } from "../wcl/tiers.js";
import { refreshGuild } from "./shared.js";

let task: cron.ScheduledTask | null = null;
let runInProgress = false;

// Refresh all active guilds once (sequential, oldest-fetched first so stale guilds go first).
export async function refreshActiveGuilds(): Promise<number> {
  if (runInProgress) {
    console.log("[scheduler] a refresh is already in progress — skipping this trigger");
    return 0;
  }
  runInProgress = true;
  try {
    const guilds = await prisma.guild.findMany({
      where: { trackingStatus: "active" },
      orderBy: [{ lastFetchedAt: "asc" }, { id: "asc" }],
    });
    console.log(`[scheduler] refreshing ${guilds.length} active guild(s)`);
    logRateLimit("scheduler-start", await getRateLimitData());
    if (guilds.length > 0) await syncTrackedTiers(); // keep the tier catalog current
    let done = 0;
    for (const g of guilds) {
      await refreshGuild(g.id, g.wclId, g.name, "scheduler");
      done += 1;
    }
    console.log(`[scheduler] refreshed ${done} guild(s)`);
    logRateLimit("scheduler-end", await getRateLimitData());
    return done;
  } finally {
    runInProgress = false;
  }
}

// Start the cron schedule. FETCH_CRON e.g. "0 6 * * *" (daily 06:00).
export function startScheduler(): void {
  if (task) return;
  if (!cron.validate(env.FETCH_CRON)) {
    console.error(`[scheduler] invalid FETCH_CRON "${env.FETCH_CRON}" — scheduler not started`);
    return;
  }
  task = cron.schedule(env.FETCH_CRON, () => {
    console.log(`[scheduler] cron fired (${env.FETCH_CRON})`);
    void refreshActiveGuilds();
  });
  console.log(`[scheduler] started on cron "${env.FETCH_CRON}"`);
}

export function stopScheduler(): void {
  task?.stop();
  task = null;
}
