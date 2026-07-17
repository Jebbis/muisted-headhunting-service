// Shared cross-boundary types. The backend produces these; the frontend consumes them.
// Never duplicate these shapes on either side — import from @wcl/shared. These match the
// M3 data model (name-keyed players, zoneRankings parses, read-time death metric).

// ---------------------------------------------------------------------------
// Enums / unions
// ---------------------------------------------------------------------------

export type TrackingStatus = "pending" | "fetching" | "active" | "error";
export type Metric = "dps" | "hps";
export type Role = "dps" | "healer" | "tank";
export type LeaderboardMetric = "parses" | "deaths";

// ---------------------------------------------------------------------------
// Core entities
// ---------------------------------------------------------------------------

export interface Tier {
  id: number;
  wclZoneId: number;
  name: string;
  expansion: string | null;
  sortOrder: number;
  encounters: EncounterInfo[];
}

export interface EncounterInfo {
  wclId: number;
  name: string;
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
  worldRank: number | null;
  regionRank: number | null;
  serverRank: number | null;
  lastFetchedAt: string | null; // ISO
}

export interface PlayerSummary {
  id: number;
  name: string;
  classSlug: string | null;
  server: string | null;
  role: Role | null;
}

// A player's best parse on one boss (from zoneRankings).
export interface BossParse {
  encounterId: number;
  encounterName: string;
  metric: Metric;
  specName: string | null;
  bestPercent: number | null;
  totalKills: number;
}

// Computed death metric for a player in a scope (tier-overall or one boss).
export interface DeathStat {
  pullsPresent: number;
  countedDeaths: number;
  diedFirst: number;
  deathRate: number | null; // %, or null when never present
}

// The death-metric settings that produced a computation (echoed back).
export interface DeathSettings {
  cutoffAfterDeaths: number;
  massDeathCount: number;
  massDeathWindowMs: number;
}

// ---------------------------------------------------------------------------
// API responses
// ---------------------------------------------------------------------------

export interface HealthResponse {
  status: "ok";
  time: string;
}

export type TiersResponse = Tier[];
export type GuildListResponse = GuildSummary[];

// GET /api/guilds/:id?tier=&encounter=&cutoff=&massCount=&massWindow=
export interface GuildDetailResponse {
  guild: GuildSummary;
  tier: Tier | null;
  encounterId: number | null; // scope: null = tier-overall, else the boss
  totalPulls: number;
  excludedPulls: number;
  avgDeathRate: number | null; // guild-wide death% for this scope (total deaths / total presences)
  deathSettings: DeathSettings;
  players: GuildPlayerRow[];
}

export interface GuildPlayerRow {
  player: PlayerSummary;
  death: DeathStat;
  parseAvg: number | null; // tier best-performance average
}

// GET /api/players/:id
export interface PlayerDetailResponse {
  player: PlayerSummary;
  deathSettings: DeathSettings;
  tiers: PlayerTierRow[];
}

export interface PlayerTierRow {
  tier: Tier;
  guild: { id: number; name: string } | null;
  parseAvg: number | null;
  deathOverall: DeathStat;
  bosses: Array<{
    encounterId: number;
    encounterName: string;
    parse: BossParse | null;
    death: DeathStat;
  }>;
}

// GET /api/leaderboards?tier=&cutoff=&massCount=&massWindow=
// One combined list: every player with BOTH parse avg and death metric, so the client can
// sort by either column. Death-rate entries need a min-pull threshold to be fair.
export interface LeaderboardResponse {
  tier: Tier;
  deathSettings: DeathSettings;
  entries: LeaderboardEntry[];
}

export interface LeaderboardEntry {
  player: PlayerSummary;
  guild: { id: number; name: string };
  parseAvg: number | null; // tier best-performance average
  death: DeathStat; // pull-weighted death metric for the tier
}

export interface AddGuildRequest {
  wclId: number;
}
