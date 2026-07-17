// Print the full guild stats for the tracked tier: computed death metric (death-metric.md §3)
// + parse best-average, per player. Read-time computation with current env settings.
import { env } from "../env.js";
import { prisma } from "../db.js";

const GUILD_ID = 572215;
const ZONE_ID = env.TRACKED_ZONE_IDS[0];

async function main() {
  const N = env.DEATH_CUTOFF_AFTER;
  const M = env.DEATH_MASS_COUNT;
  const W = env.DEATH_MASS_WINDOW_MS;

  const guild = await prisma.guild.findUnique({ where: { wclId: GUILD_ID } });
  const tier = await prisma.tier.findUnique({ where: { wclZoneId: ZONE_ID } });
  if (!guild || !tier) throw new Error("guild/tier not found");

  // Load all progress pulls for this guild+tier with presences + ordered deaths.
  const pulls = await prisma.progressPull.findMany({
    where: { guildId: guild.id, tierId: tier.id },
    include: {
      presences: true,
      deaths: { orderBy: { deathOrder: "asc" } },
    },
  });

  // Compute death metric per player (death-metric.md §3).
  const stat = new Map<number, { present: number; counted: number; first: number }>();
  const get = (pid: number) => {
    let s = stat.get(pid);
    if (!s) { s = { present: 0, counted: 0, first: 0 }; stat.set(pid, s); }
    return s;
  };

  let excludedPulls = 0;
  for (const pull of pulls) {
    const deaths = pull.deaths; // already ordered by deathOrder
    // mass-death exclusion: M+ deaths within W ms of the first death -> discard whole pull
    if (deaths.length > 0) {
      const first = Number(deaths[0].deathTime);
      const inWindow = deaths.filter((d) => Number(d.deathTime) <= first + W).length;
      if (inWindow >= M) { excludedPulls++; continue; }
    }
    // presence (non-excluded pulls only)
    for (const p of pull.presences) get(p.playerId).present += 1;
    // first N deaths each count
    const counted = deaths.slice(0, N);
    counted.forEach((d, i) => {
      const s = get(d.playerId);
      s.counted += 1;
      if (i === 0) s.first += 1;
    });
  }

  // Join with players + memberships (parse avg) + parse count.
  const memberships = await prisma.membership.findMany({
    where: { guildId: guild.id, tierId: tier.id },
    include: { player: { include: { _count: { select: { parses: true } } } } },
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
    const s = stat.get(m.playerId) ?? { present: 0, counted: 0, first: 0 };
    return {
      name: m.player.name,
      present: s.present,
      counted: s.counted,
      first: s.first,
      deathRate: s.present > 0 ? (s.counted / s.present) * 100 : 0,
      parseAvg: m.bestAvg,
    };
  });

  console.log(`\n=== ${guild.name} — ${tier.name} (Mythic) ===`);
  console.log(`${pulls.length} progress pulls (${excludedPulls} excluded as mass-death wipes)`);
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
