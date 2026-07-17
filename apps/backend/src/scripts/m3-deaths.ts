// Phase 1: ingest progress-pull DEATH data for guild 572215, tracked tier.
// Run: npm run m3:deaths -w @wcl/backend
import { env } from "../env.js";
import { prisma } from "../db.js";
import { getRateLimitData, logRateLimit } from "../wcl/client.js";
import { syncTrackedTiers } from "../wcl/tiers.js";
import { ingestDeaths } from "../wcl/ingest.js";

const GUILD_ID = 572215;
const ZONE_ID = env.TRACKED_ZONE_IDS[0];

async function main(): Promise<void> {
  logRateLimit("start", await getRateLimitData());
  await syncTrackedTiers();

  console.log(`\n=== ingest DEATHS guild ${GUILD_ID} zone ${ZONE_ID} ===`);
  const summary = await ingestDeaths(GUILD_ID, ZONE_ID);
  console.log("summary:", JSON.stringify(summary, null, 2));

  const [pulls, presences, deaths, players, memberships] = await Promise.all([
    prisma.progressPull.count(),
    prisma.pullPresence.count(),
    prisma.pullDeath.count(),
    prisma.player.count(),
    prisma.membership.count(),
  ]);
  console.log("DB:", { pulls, presences, deaths, players, memberships });

  const withServer = await prisma.player.count({ where: { server: { not: null } } });
  console.log(`players with real server: ${withServer}/${players}`);
}

main()
  .then(() => prisma.$disconnect())
  .then(() => process.exit(0))
  .catch(async (e) => {
    console.error("DEATHS FAILED:", (e as any)?.response?.errors ?? (e as any)?.message ?? e);
    await prisma.$disconnect();
    process.exit(1);
  });
