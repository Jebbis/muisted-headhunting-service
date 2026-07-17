// Phase 2: ingest PARSE data (zoneRankings) for guild 572215, tracked tier. Independent of
// deaths -- run any time after the roster exists. Run: npm run m3:parses -w @wcl/backend
import { env } from "../env.js";
import { prisma } from "../db.js";
import { getRateLimitData, logRateLimit } from "../wcl/client.js";
import { ingestParses } from "../wcl/ingest.js";

const GUILD_ID = 572215;
const ZONE_ID = env.TRACKED_ZONE_IDS[0];

async function main(): Promise<void> {
  logRateLimit("start", await getRateLimitData());

  console.log(`\n=== ingest PARSES guild ${GUILD_ID} zone ${ZONE_ID} ===`);
  const summary = await ingestParses(GUILD_ID, ZONE_ID);
  console.log("summary:", JSON.stringify(summary, null, 2));

  console.log("\n=== top 8 players by tier best-performance average ===");
  const top = await prisma.membership.findMany({
    take: 8,
    where: { bestAvg: { not: null } },
    orderBy: { bestAvg: "desc" },
    include: { player: true },
  });
  top.forEach((m) => console.log(`  ${m.player.name}: ${m.bestAvg?.toFixed(1)}% avg`));

  console.log("\n=== top 5 single-boss parses ===");
  const parses = await prisma.parse.findMany({
    take: 5,
    orderBy: { bestPercent: "desc" },
    include: { player: true },
  });
  parses.forEach((p) =>
    console.log(`  ${p.player.name} | ${p.encounterName} ${p.metric} | ${p.bestPercent}%`),
  );
}

main()
  .then(() => prisma.$disconnect())
  .then(() => process.exit(0))
  .catch(async (e) => {
    console.error("PARSES FAILED:", (e as any)?.response?.errors ?? (e as any)?.message ?? e);
    await prisma.$disconnect();
    process.exit(1);
  });
