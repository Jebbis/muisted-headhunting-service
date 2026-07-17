// Read-time death-metric computation (death-metric.md sections 0/3). The single source of
// truth used by BOTH the read API and the stats scripts. Given raw stored progress pulls +
// current settings, it applies the mass-death exclusion and cut-off-after-N rule and tallies
// per-player. Changing settings re-scores instantly with no refetch.
import { prisma } from "../db.js";
import { env } from "../env.js";

export interface DeathSettings {
  cutoffAfterDeaths: number; // N: first N deaths per pull count
  massDeathCount: number; // M: >= M deaths in the window excludes the whole pull
  massDeathWindowMs: number; // W: window from the first death
}

// Resolve settings from optional overrides, falling back to env defaults.
export function resolveDeathSettings(overrides?: Partial<DeathSettings>): DeathSettings {
  return {
    cutoffAfterDeaths: overrides?.cutoffAfterDeaths ?? env.DEATH_CUTOFF_AFTER,
    massDeathCount: overrides?.massDeathCount ?? env.DEATH_MASS_COUNT,
    massDeathWindowMs: overrides?.massDeathWindowMs ?? env.DEATH_MASS_WINDOW_MS,
  };
}

export interface PlayerDeathStat {
  playerId: number;
  pullsPresent: number;
  countedDeaths: number;
  diedFirst: number;
  deathRate: number | null; // countedDeaths / pullsPresent * 100, or null if never present
}

export interface DeathComputation {
  totalPulls: number;
  excludedPulls: number; // mass-death wipes discarded
  settings: DeathSettings;
  byPlayer: Map<number, PlayerDeathStat>;
}

// Compute the death metric for a guild+tier, optionally scoped to one encounter.
export async function computeDeaths(
  guildId: number,
  tierId: number,
  opts?: { encounterId?: number; settings?: Partial<DeathSettings> },
): Promise<DeathComputation> {
  const settings = resolveDeathSettings(opts?.settings);
  const { cutoffAfterDeaths: N, massDeathCount: M, massDeathWindowMs: W } = settings;

  const pulls = await prisma.progressPull.findMany({
    where: {
      guildId,
      tierId,
      ...(opts?.encounterId != null ? { encounterId: opts.encounterId } : {}),
    },
    include: { presences: true, deaths: { orderBy: { deathOrder: "asc" } } },
  });

  const byPlayer = new Map<number, PlayerDeathStat>();
  const get = (pid: number): PlayerDeathStat => {
    let s = byPlayer.get(pid);
    if (!s) {
      s = { playerId: pid, pullsPresent: 0, countedDeaths: 0, diedFirst: 0, deathRate: null };
      byPlayer.set(pid, s);
    }
    return s;
  };

  let excludedPulls = 0;
  for (const pull of pulls) {
    const deaths = pull.deaths; // ordered by deathOrder asc
    // mass-death exclusion: M+ deaths within W ms of the first death -> discard whole pull
    if (deaths.length > 0) {
      const first = Number(deaths[0].deathTime);
      const inWindow = deaths.filter((d) => Number(d.deathTime) <= first + W).length;
      if (inWindow >= M) {
        excludedPulls += 1;
        continue;
      }
    }
    // presence (non-excluded pulls only)
    for (const p of pull.presences) get(p.playerId).pullsPresent += 1;
    // first N deaths each count; the first (order 0) also increments diedFirst
    deaths.slice(0, N).forEach((d, i) => {
      const s = get(d.playerId);
      s.countedDeaths += 1;
      if (i === 0) s.diedFirst += 1;
    });
  }

  // finalize deathRate
  for (const s of byPlayer.values()) {
    s.deathRate = s.pullsPresent > 0 ? (s.countedDeaths / s.pullsPresent) * 100 : null;
  }

  return { totalPulls: pulls.length, excludedPulls, settings, byPlayer };
}
