// Manually drain all pending guilds once (deaths + parses for tracked tiers), rate-limit
// aware. Same logic the in-process worker uses. Run: npm run backfill -w @wcl/backend
import { prisma } from "../db.js";
import { drainPending } from "../jobs/backfill.js";

async function main(): Promise<void> {
  const pending = await prisma.guild.count({ where: { trackingStatus: "pending" } });
  console.log(`pending guilds: ${pending}`);
  if (pending === 0) {
    console.log("nothing to backfill.");
    return;
  }
  const n = await drainPending();
  console.log(`backfilled ${n} guild(s).`);
}

main()
  .then(() => prisma.$disconnect())
  .then(() => process.exit(0))
  .catch(async (e) => {
    console.error("BACKFILL FAILED:", (e as any)?.response?.errors ?? (e as any)?.message ?? e);
    await prisma.$disconnect();
    process.exit(1);
  });
