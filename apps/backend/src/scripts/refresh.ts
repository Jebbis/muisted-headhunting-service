// Manually refresh all ACTIVE guilds once (deaths + parses for tracked tiers), rate-limit
// aware. Same logic the daily scheduler runs. Run: npm run refresh -w @wcl/backend
import { prisma } from "../db.js";
import { refreshActiveGuilds } from "../jobs/scheduler.js";

async function main(): Promise<void> {
  const active = await prisma.guild.count({ where: { trackingStatus: "active" } });
  console.log(`active guilds: ${active}`);
  if (active === 0) {
    console.log("nothing to refresh.");
    return;
  }
  const n = await refreshActiveGuilds();
  console.log(`refreshed ${n} guild(s).`);
}

main()
  .then(() => prisma.$disconnect())
  .then(() => process.exit(0))
  .catch(async (e) => {
    console.error("REFRESH FAILED:", (e as any)?.response?.errors ?? (e as any)?.message ?? e);
    await prisma.$disconnect();
    process.exit(1);
  });
