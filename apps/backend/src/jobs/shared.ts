// Shared job helpers used by both the backfill worker and the daily scheduler.
// Central home for the rate-limit floor gate and the per-guild refresh, so both jobs pause on
// the SAME budget floor and can safely overlap (ingestion is idempotent).
import { prisma } from "../db.js";
import { env } from "../env.js";
import { getRateLimitData } from "../wcl/client.js";
import { ingestDeaths, ingestParses } from "../wcl/ingest.js";
import { clearCache } from "../routes/cache.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Block until the WCL budget is above RATE_LIMIT_FLOOR (sleeps through the hourly reset if
// needed). Shared by backfill + scheduler so they coordinate via the same floor.
export async function waitForBudget(label = "job"): Promise<void> {
  for (;;) {
    const rl = await getRateLimitData();
    const remaining = rl.limitPerHour - rl.pointsSpentThisHour;
    if (remaining >= env.RATE_LIMIT_FLOOR) return;
    const waitMs = Math.max(5_000, (rl.pointsResetIn + 5) * 1000);
    console.log(
      `[${label}] budget ${remaining} < floor ${env.RATE_LIMIT_FLOOR} — sleeping ${Math.round(waitMs / 1000)}s until reset`,
    );
    await sleep(waitMs);
  }
}

// Refresh one guild across all tracked tiers (deaths + parses). Deaths are boss-locked so
// cleared bosses cost almost nothing; parses always refresh. Marks fetching/active/error.
// Never throws — a single guild failing must not abort the caller's loop.
export async function refreshGuild(
  guildId: number,
  wclId: number,
  name: string,
  label = "job",
): Promise<void> {
  try {
    await prisma.guild.update({ where: { id: guildId }, data: { trackingStatus: "fetching" } });
    for (const zoneId of env.TRACKED_ZONE_IDS) {
      await waitForBudget(label);
      console.log(`[${label}] ${name} (id ${wclId}) zone ${zoneId}: deaths…`);
      await ingestDeaths(wclId, zoneId);
      await waitForBudget(label);
      console.log(`[${label}] ${name} zone ${zoneId}: parses…`);
      await ingestParses(wclId, zoneId);
    }
    await prisma.guild.update({ where: { id: guildId }, data: { trackingStatus: "active" } });
    clearCache(); // fresh data — invalidate cached leaderboards so it shows immediately
    console.log(`[${label}] ${name}: done (active)`);
  } catch (err) {
    console.error(`[${label}] ${name}: FAILED —`, (err as Error).message);
    await prisma.guild
      .update({ where: { id: guildId }, data: { trackingStatus: "error" } })
      .catch(() => {});
  }
}
