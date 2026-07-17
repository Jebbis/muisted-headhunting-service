// M2 verification script: prove WCL auth works end-to-end.
//   1. sync tracked tiers (name + encounters) into the DB
//   2. fetch the configured guild by id and print it
//   3. print rate-limit budget before and after
// Run: npm run m2 -w @wcl/backend
import { env } from "../env.js";
import { prisma } from "../db.js";
import { getRateLimitData, logRateLimit, wclRequest } from "../wcl/client.js";
import { syncTrackedTiers } from "../wcl/tiers.js";
import { GUILD_BY_ID, type GuildByIdResponse } from "../wcl/queries.js";

const GUILD_ID = 572215; // Muisted (Stormreaver-EU)

async function main(): Promise<void> {
  console.log("=== rate-limit (start) ===");
  logRateLimit("start", await getRateLimitData());

  console.log(`\n=== syncing tracked tiers: [${env.TRACKED_ZONE_IDS.join(", ")}] ===`);
  const tiers = await syncTrackedTiers();
  for (const t of tiers) {
    console.log(`  tier ${t.wclZoneId} "${t.name}" — ${t.encounterCount} encounters`);
  }

  console.log("\n=== tiers + encounters in DB ===");
  const dbTiers = await prisma.tier.findMany({
    include: { encounters: { orderBy: { sortOrder: "asc" } } },
    orderBy: { sortOrder: "desc" },
  });
  for (const t of dbTiers) {
    console.log(`  [${t.wclZoneId}] ${t.name} (${t.expansion ?? "?"}) — ${t.encounters.length} bosses`);
    for (const e of t.encounters) console.log(`      - ${e.name} (${e.wclId})`);
  }

  console.log(`\n=== fetching guild ${GUILD_ID} ===`);
  const g = await wclRequest<GuildByIdResponse>(GUILD_BY_ID, { id: GUILD_ID });
  console.log(JSON.stringify(g.guildData.guild, null, 2));

  console.log("\n=== rate-limit (end) ===");
  logRateLimit("end", await getRateLimitData());
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("M2 FAILED:", (err as any)?.response?.errors ?? (err as any)?.message ?? err);
    await prisma.$disconnect();
    process.exit(1);
  });
