// Print the full guild stats for the tracked tier: computed death metric (death-metric.md §3)
// + parse best-average, per player. Read-time computation with current env settings.
import { env } from "../env.js";
import { prisma } from "../db.js";
import { computeDeaths } from "../death/compute.js";

const GUILD_ID = 572215;
const ZONE_ID = env.TRACKED_ZONE_IDS[0];

async function main() {
  const N = env.DEATH_CUTOFF_AFTER;
  const M = env.DEATH_MASS_COUNT;
  const W = env.DEATH_MASS_WINDOW_MS;

  const guild = await prisma.guild.findUnique({ where: { wclId: GUILD_ID } });
  const tier = await prisma.tier.findUnique({ where: { wclZoneId: ZONE_ID } });
  if (!guild || !tier) throw new Error("guild/tier not found");

  // Compute death metric via the shared module (same code the API uses).
  const comp = await computeDeaths(guild.id, tier.id, {
    settings: { cutoffAfterDeaths: N, massDeathCount: M, massDeathWindowMs: W },
  });
  const excludedPulls = comp.excludedPulls;

  const memberships = await prisma.membership.findMany({
    where: { guildId: guild.id, tierId: tier.id },
    include: { player: true },
  });

  type Row = {
    name: string;
    present: number;
    counted: number;
    first: number;
    deathRate: number;
    parseAvg: number | null;
  };
  const rows: Row[] = memberships.map((m) => {
    const s = comp.byPlayer.get(m.playerId);
    return {
      name: m.player.name,
      present: s?.pullsPresent ?? 0,
      counted: s?.countedDeaths ?? 0,
      first: s?.diedFirst ?? 0,
      deathRate: s?.deathRate ?? 0,
      parseAvg: m.bestAvg,
    };
  });

  console.log(`\n=== ${guild.name} — ${tier.name} (Mythic) ===`);
  console.log(`${comp.totalPulls} progress pulls (${excludedPulls} excluded as mass-death wipes)`);
  console.log(`Death settings: first ${N} deaths/pull count; ${M}+ deaths within ${W / 1000}s excludes the pull\n`);

  // --- DEATH LEADERBOARD (worst first) ---
  console.log("DEATH METRIC (higher = dies more) — sorted worst first:");
  console.log("  death%   deaths  first  pulls  player");
  console.log("  ------   ------  -----  -----  ------");
  for (const r of [...rows].sort((a, b) => b.deathRate - a.deathRate)) {
    console.log(
      `  ${r.deathRate.toFixed(1).padStart(5)}%  ` +
        `${String(r.counted).padStart(6)}  ${String(r.first).padStart(5)}  ` +
        `${String(r.present).padStart(5)}  ${r.name}`,
    );
  }

  // --- PARSE LEADERBOARD (best first) ---
  console.log("\nPARSE (tier best-performance average) — sorted best first:");
  console.log("  parse%   player");
  console.log("  ------   ------");
  for (const r of [...rows].filter((r) => r.parseAvg != null).sort((a, b) => (b.parseAvg ?? 0) - (a.parseAvg ?? 0))) {
    console.log(`  ${(r.parseAvg ?? 0).toFixed(1).padStart(5)}%  ${r.name}`);
  }
}

main().then(() => prisma.$disconnect()).then(() => process.exit(0));
