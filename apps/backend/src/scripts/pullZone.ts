// One-off: sync tracked tiers, then ingest deaths+parses for the given guilds on ONE zone.
// Run: npm run pull:zone -w @wcl/backend -- <zoneId> <wclGuildId> [<wclGuildId> ...]
import { prisma } from "../db.js";
import { getRateLimitData, logRateLimit } from "../wcl/client.js";
import { syncTrackedTiers } from "../wcl/tiers.js";
import { ingestDeaths, ingestParses } from "../wcl/ingest.js";

async function main(): Promise<void> {
  const zoneId = Number(process.argv[2]);
  const guildIds = process.argv.slice(3).map(Number);
  if (!zoneId || guildIds.length === 0) {
    console.error("usage: pull:zone -- <zoneId> <wclGuildId> [more...]");
    process.exit(1);
  }

  logRateLimit("start", await getRateLimitData());
  console.log("syncing tracked tiers…");
  await syncTrackedTiers();

  for (const gid of guildIds) {
    console.log(`\n=== guild ${gid} zone ${zoneId}: DEATHS ===`);
    const d = await ingestDeaths(gid, zoneId);
    console.log("deaths:", JSON.stringify(d));
    console.log(`=== guild ${gid} zone ${zoneId}: PARSES ===`);
    const p = await ingestParses(gid, zoneId);
    console.log("parses:", JSON.stringify(p));
  }

  logRateLimit("end", await getRateLimitData());
}

main()
  .then(() => prisma.$disconnect())
  .then(() => process.exit(0))
  .catch(async (e) => {
    console.error("PULL FAILED:", (e as any)?.response?.errors ?? (e as any)?.message ?? e);
    await prisma.$disconnect();
    process.exit(1);
  });
