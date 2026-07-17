// Boss-specific stats: computed death metric (death-metric.md §3, boss-scoped) + per-boss
// parse %, for one encounter. Run: npm run stats:boss -w @wcl/backend -- <encounterId?>
// With no arg, prints a per-boss summary table for every tracked boss.
import { env } from "../env.js";
import { prisma } from "../db.js";

const GUILD_ID = 572215;
const ZONE_ID = env.TRACKED_ZONE_IDS[0];

async function main() {
  const N = env.DEATH_CUTOFF_AFTER;
  const M = env.DEATH_MASS_COUNT;
  const W = env.DEATH_MASS_WINDOW_MS;
  const argEnc = process.argv[2] ? Number(process.argv[2]) : null;

  const guild = await prisma.guild.findUnique({ where: { wclId: GUILD_ID } });
  const tier = await prisma.tier.findUnique({
    where: { wclZoneId: ZONE_ID },
    include: { encounters: { orderBy: { sortOrder: "asc" } } },
  });
  if (!guild || !tier) throw new Error("guild/tier not found");

  // Compute the death metric for a single encounter, returning per-player rows.
  async function computeBoss(encounterId: number) {
    const pulls = await prisma.progressPull.findMany({
      where: { guildId: guild!.id, tierId: tier!.id, encounterId },
      include: { presences: true, deaths: { orderBy: { deathOrder: "asc" } } },
    });
    const stat = new Map<number, { present: number; counted: number; first: number }>();
    const get = (pid: number) => {
      let s = stat.get(pid);
      if (!s) { s = { present: 0, counted: 0, first: 0 }; stat.set(pid, s); }
      return s;
    };
    let excluded = 0;
    for (const pull of pulls) {
      const deaths = pull.deaths;
      if (deaths.length > 0) {
        const first = Number(deaths[0].deathTime);
        const inWindow = deaths.filter((d) => Number(d.deathTime) <= first + W).length;
        if (inWindow >= M) { excluded++; continue; }
      }
      for (const p of pull.presences) get(p.playerId).present += 1;
      deaths.slice(0, N).forEach((d, i) => {
        const s = get(d.playerId);
        s.counted += 1;
        if (i === 0) s.first += 1;
      });
    }
    return { pullCount: pulls.length, excluded, stat };
  }

  const nameById = new Map(
    (await prisma.player.findMany()).map((p) => [p.id, p.name]),
  );

  if (argEnc == null) {
    // Summary table: one row per boss.
    console.log(`\n=== ${guild.name} — ${tier.name}: per-boss summary ===`);
    console.log("  pulls  excl  deaths  players  boss");
    console.log("  -----  ----  ------  -------  ----");
    for (const enc of tier.encounters) {
      const { pullCount, excluded, stat } = await computeBoss(enc.wclId);
      if (pullCount === 0) continue;
      let deaths = 0, players = 0;
      for (const s of stat.values()) { deaths += s.counted; if (s.present > 0) players++; }
      console.log(
        `  ${String(pullCount).padStart(5)}  ${String(excluded).padStart(4)}  ` +
          `${String(deaths).padStart(6)}  ${String(players).padStart(7)}  ${enc.name}`,
      );
    }
    console.log("\nRun with an encounterId for a per-player breakdown, e.g.:");
    console.log("  npm run stats:boss -w @wcl/backend -- 3135   (Dimensius)");
    return;
  }

  // Detailed per-player breakdown for one boss.
  const enc = tier.encounters.find((e) => e.wclId === argEnc);
  const { pullCount, excluded, stat } = await computeBoss(argEnc);
  console.log(`\n=== ${enc?.name ?? argEnc} — ${guild.name} (Mythic) ===`);
  console.log(`${pullCount} progress pulls (${excluded} excluded as mass-death wipes)\n`);

  // per-boss parse % for this encounter
  const parses = await prisma.parse.findMany({
    where: { guildId: guild.id, tierId: tier.id, encounterId: argEnc },
  });
  const parseByPlayer = new Map(parses.map((p) => [p.playerId, p.bestPercent]));

  const rows = [...stat.entries()].map(([pid, s]) => ({
    name: nameById.get(pid) ?? String(pid),
    ...s,
    rate: s.present > 0 ? (s.counted / s.present) * 100 : 0,
    parse: parseByPlayer.get(pid) ?? null,
  }));

  console.log("  death%   deaths  first  pulls  parse%  player");
  console.log("  ------   ------  -----  -----  ------  ------");
  for (const r of rows.sort((a, b) => b.rate - a.rate)) {
    console.log(
      `  ${r.rate.toFixed(1).padStart(5)}%  ${String(r.counted).padStart(6)}  ` +
        `${String(r.first).padStart(5)}  ${String(r.present).padStart(5)}  ` +
        `${(r.parse != null ? r.parse.toFixed(0) + "%" : "-").padStart(6)}  ${r.name}`,
    );
  }
}

main().then(() => prisma.$disconnect()).then(() => process.exit(0));
