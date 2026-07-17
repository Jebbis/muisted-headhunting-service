// Shared cross-boundary types (start.md §13). The backend produces these; the frontend
// consumes them. Never duplicate these shapes on either side — import from @wcl/shared.

// ---------------------------------------------------------------------------
// Domain enums / unions
// ---------------------------------------------------------------------------

export type TrackingStatus = "pending" | "active" | "error";
export type Metric = "dps" | "hps";
export type LeaderboardMetric = "parses" | "deaths";

// ---------------------------------------------------------------------------
// Core entities (as returned by the read API — not the raw Prisma rows)
// ---------------------------------------------------------------------------

export interface Tier {
  id: number;
  wclZoneId: number;
  name: string;
  expansion: string | null;
  sortOrder: number;
}

export interface GuildSummary {
  id: number;
  wclId: number;
  name: string;
  serverSlug: string;
  region: string;
  faction: string | null;
  trackingStatus: TrackingStatus;
  lastFetchedAt: string | null; // ISO date
}

export interface PlayerSummary {
  id: number;
  wclId: number;
  name: string;
  classSlug: string | null;
}

export interface ParseEntry {
  encounterId: number;
  encounterName: string;
  difficulty: string;
  specName: string | null;
  metric: Metric;
  percentile: number | null;
  rankPercentile: number | null;
  amount: number | null;
  // Guild the parse was earned with (leaderboard attribution).
  guild: { id: number; name: string };
}

// Computed death metric for a scope (tier-overall or one boss). See death-metric.md §3.
export interface DeathMetric {
  encounterId: number | null; // null = tier-overall
  encounterName: string | null;
  pullsPresent: number;
  countedDeaths: number;
  diedFirstCount: number;
  deathRate: number | null; // countedDeaths / pullsPresent, or null when pullsPresent === 0
}

// The death-metric settings actually applied to a computation (echoed back so the client
// knows what thresholds produced the numbers). See death-metric.md §6.
export interface DeathSettings {
  cutoffAfterDeaths: number;
  massDeathCount: number;
  massDeathWindowMs: number;
  difficulty: number;
}

// ---------------------------------------------------------------------------
// API response shapes
// ---------------------------------------------------------------------------

export interface HealthResponse {
  status: "ok";
  time: string; // ISO
}

export type TiersResponse = Tier[];

export type GuildListResponse = GuildSummary[];

export interface GuildDetailResponse {
  guild: GuildSummary;
  tier: Tier | null; // the tier this view is scoped to (null if guild has no data yet)
  players: Array<{
    player: PlayerSummary;
    parses: ParseEntry[];
    death: DeathMetric; // scoped to tier, or to `encounter` if the query narrowed it
  }>;
  deathSettings: DeathSettings;
}

export interface PlayerDetailResponse {
  player: PlayerSummary;
  // History grouped by tier.
  tiers: Array<{
    tier: Tier;
    parses: ParseEntry[];
    deathOverall: DeathMetric;
    deathByBoss: DeathMetric[];
  }>;
  deathSettings: DeathSettings;
}

export interface LeaderboardParseEntry {
  rank: number;
  player: PlayerSummary;
  guild: { id: number; name: string };
  best: ParseEntry; // the single best parse backing this rank
}

export interface LeaderboardDeathEntry {
  rank: number;
  player: PlayerSummary;
  guild: { id: number; name: string };
  death: DeathMetric;
}

export interface LeaderboardResponse {
  tier: Tier;
  metric: LeaderboardMetric;
  parseEntries?: LeaderboardParseEntry[];
  deathEntries?: LeaderboardDeathEntry[];
  deathSettings?: DeathSettings;
}

// POST /api/guilds request body.
export interface AddGuildRequest {
  wclId: number;
  region?: string;
  serverSlug?: string;
}
