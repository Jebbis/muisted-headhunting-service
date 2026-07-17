// Print all players with how many progress pulls they were present in + parse/death counts.
// Sorted by pulls-present desc (guild core at the top, one-off pugs at the bottom).
import { prisma } from "../db.js";

async function main() {
  const players = await prisma.player.findMany({
    include: {
      _count: { select: { pullPresences: true, pullDeaths: true, parses: true } },
    },
  });

  players.sort((a, b) => b._count.pullPresences - a._count.pullPresences);

  console.log(`Total players: ${players.length}\n`);
  console.log("  present  deaths  parses  name (class) [server]");
  console.log("  -------  ------  ------  ----------------------");
  for (const p of players) {
    console.log(
      `  ${String(p._count.pullPresences).padStart(7)}  ` +
        `${String(p._count.pullDeaths).padStart(6)}  ` +
        `${String(p._count.parses).padStart(6)}  ` +
        `${p.name} (${p.classSlug ?? "?"})${p.server ? ` [${p.server}]` : ""}`,
    );
  }
}

main().then(() => prisma.$disconnect()).then(() => process.exit(0));
