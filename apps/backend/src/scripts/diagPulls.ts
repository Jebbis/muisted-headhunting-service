// Diagnose why a boss's progress-pull count differs from expectation. Fetches the same WCL
// data ingestion uses, and categorizes every fight on the target boss: progress-kept,
// post-kill (excluded), or dedup-collision (would be merged). No DB writes.
// Run: npx tsx src/scripts/diagPulls.ts <wclGuildId> <zoneId> <encounterId>
import { wclRequest, logRateLimit, getRateLimitData } from "../wcl/client.js";
import {
  PROGRESS_RACE, GUILD_REPORTS,
  type ProgressRaceResponse, type GuildReportsResponse, type ReportFight,
} from "../wcl/queries.js";
import { env } from "../env.js";

const DEDUP_WINDOW_MS = 30_000;

async function main() {
  const guildId = Number(process.argv[2]);
  const zoneId = Number(process.argv[3]);
  const encId = Number(process.argv[4]);
  const difficulty = env.DEATH_DIFFICULTY;

  const pr = await wclRequest<ProgressRaceResponse>(PROGRESS_RACE, { guildId, zoneId, difficulty });
  const race = pr.progressRaceData.progressRace?.[0];
  const enc = race?.encounters.find((e) => e.id === encId);
  const fk = enc?.isKilled ? enc.killedAtTimestamp : null;
  console.log(`boss: ${enc?.name} | killed=${enc?.isKilled} killedAt=${fk} | progressRace pullCount=${enc?.pullCount}`);

  // all reports
  const reports: GuildReportsResponse["reportData"]["reports"]["data"] = [];
  let page = 1;
  for (;;) {
    const r = await wclRequest<GuildReportsResponse>(GUILD_REPORTS, { guildId, zoneId, difficulty, page });
    reports.push(...r.reportData.reports.data);
    if (!r.reportData.reports.has_more_pages) break;
    page += 1;
  }
  console.log(`reports fetched: ${reports.length}`);

  // gather every fight on this boss across all reports
  type F = { report: string; fightId: number; absStart: number; kill: boolean | null; isProgress: boolean };
  const all: F[] = [];
  for (const report of reports) {
    for (const f of (report.fights ?? []) as ReportFight[]) {
      if (f.encounterID !== encId) continue;
      const absStart = report.startTime + f.startTime;
      const isProgress = fk == null || absStart <= fk;
      all.push({ report: report.code, fightId: f.id, absStart, kill: f.kill, isProgress });
    }
  }
  all.sort((a, b) => a.absStart - b.absStart);

  const totalOnBoss = all.length;
  const progressFights = all.filter((f) => f.isProgress);
  const postKill = all.filter((f) => !f.isProgress);

  // simulate dedup: walk progress fights, collapse any within DEDUP_WINDOW_MS of a kept one
  const kept: F[] = [];
  const merged: F[] = [];
  for (const f of progressFights) {
    const dup = kept.find((k) => Math.abs(k.absStart - f.absStart) <= DEDUP_WINDOW_MS);
    if (dup) merged.push(f);
    else kept.push(f);
  }

  console.log(`\ntotal fights on boss (all reports): ${totalOnBoss}`);
  console.log(`  post-kill (excluded): ${postKill.length}`);
  console.log(`  progress fights: ${progressFights.length}`);
  console.log(`    -> kept after dedup: ${kept.length}`);
  console.log(`    -> merged as duplicates: ${merged.length}`);

  // show merged ones with the gap to their dup — these are the suspects
  if (merged.length) {
    console.log("\nMERGED (possible false-positive dupes):");
    for (const m of merged) {
      const dup = kept.find((k) => Math.abs(k.absStart - m.absStart) <= DEDUP_WINDOW_MS)!;
      const gapS = Math.round(Math.abs(dup.absStart - m.absStart) / 1000);
      console.log(`  ${new Date(m.absStart).toISOString()} report=${m.report} fight=${m.fightId} <- ${gapS}s from kept ${dup.report}#${dup.fightId}`);
    }
  }
  // per-day breakdown of progress fights
  console.log("\nprogress fights by day:");
  const byDay = new Map<string, number>();
  for (const f of progressFights) {
    const d = new Date(f.absStart).toISOString().slice(0, 10);
    byDay.set(d, (byDay.get(d) ?? 0) + 1);
  }
  [...byDay.entries()].sort().forEach(([d, n]) => console.log(`  ${d}: ${n}`));

  logRateLimit("diag", await getRateLimitData());
}
main().then(() => process.exit(0)).catch((e) => { console.error(e?.response?.errors ?? e?.message ?? e); process.exit(1); });
