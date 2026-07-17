// WCL GraphQL query strings. Kept minimal per rate-limit guidance (start.md §3).
// Field shapes verified against the live v2 schema during M2.

// Fetch a guild by its WCL id. Used by add-guild (M4) and the M2 probe.
export const GUILD_BY_ID = /* GraphQL */ `
  query GuildById($id: Int!) {
    guildData {
      guild(id: $id) {
        id
        name
        faction { name }
        server {
          name
          slug
          region { slug }
        }
      }
    }
  }
`;

// Fetch one zone (raid tier) plus its boss encounters. Used to sync tracked tiers (M2).
export const ZONE_WITH_ENCOUNTERS = /* GraphQL */ `
  query ZoneWithEncounters($id: Int!) {
    worldData {
      zone(id: $id) {
        id
        name
        expansion { name }
        encounters {
          id
          name
        }
      }
    }
  }
`;

// --- M3 ingestion queries ---

// First-kill timestamps for progress detection. `progressRace` is a JSON scalar → no
// sub-selection. Returns array[1] for a single guild (death-metric.md §8).
// zoneID + difficulty are REQUIRED for correctness: without them progressRace defaults to the
// latest zone/highest difficulty, returning the wrong tier's kills (M3 finding).
export const PROGRESS_RACE = /* GraphQL */ `
  query ProgressRace($guildId: Int!, $zoneId: Int!, $difficulty: Int!) {
    progressRaceData {
      progressRace(guildID: $guildId, zoneID: $zoneId, difficulty: $difficulty)
    }
  }
`;

// List a guild's reports for a zone, with fights at the given difficulty. Paginated.
export const GUILD_REPORTS = /* GraphQL */ `
  query GuildReports($guildId: Int!, $zoneId: Int!, $difficulty: Int!, $page: Int!) {
    reportData {
      reports(guildID: $guildId, zoneID: $zoneId, page: $page, limit: 25) {
        total
        per_page
        current_page
        has_more_pages
        data {
          code
          startTime
          endTime
          title
          fights(difficulty: $difficulty) {
            id
            name
            encounterID
            difficulty
            kill
            startTime
            endTime
          }
        }
      }
    }
  }
`;

// Death table for specific fights in a report. `table` is a JSON scalar → no sub-selection.
// data.composition[] = present players, data.deathEvents[] = deaths (deathTime is ms from
// fight start; actors carry name/guid/type). ~10 points/call (death-metric.md §8).
export const REPORT_TABLE = /* GraphQL */ `
  query ReportTable($code: String!, $fightIDs: [Int]!) {
    reportData {
      report(code: $code) {
        table(fightIDs: $fightIDs)
      }
    }
  }
`;

// Parse/ranking data for specific fights. `rankings` is a JSON scalar → no sub-selection.
// data[] = one entry per fight, with encounter, difficulty, kill, and
// roles.{tanks,healers,dps}.characters[] carrying name/server/class/spec/rankPercent/amount.
export const REPORT_RANKINGS = /* GraphQL */ `
  query ReportRankings($code: String!, $fightIDs: [Int]!) {
    reportData {
      report(code: $code) {
        rankings(fightIDs: $fightIDs)
      }
    }
  }
`;

// Guild world/region/server rank for a tier (zoneRanking.progress). Cheap.
export const GUILD_ZONE_RANKING = /* GraphQL */ `
  query GuildZoneRanking($id: Int!, $zoneId: Int!) {
    guildData {
      guild(id: $id) {
        zoneRanking(zoneId: $zoneId) {
          progress {
            worldRank { number }
            regionRank { number }
            serverRank { number }
          }
        }
      }
    }
  }
`;
export interface GuildZoneRankingResponse {
  guildData: {
    guild: {
      zoneRanking: {
        progress: {
          worldRank: { number: number | null } | null;
          regionRank: { number: number | null } | null;
          serverRank: { number: number | null } | null;
        } | null;
      } | null;
    } | null;
  };
}

// Full per-character parse data for a tier. One call returns all bosses' best+median parses
// plus tier averages. `zoneRankings` is a JSON scalar (M3 finding).
export const CHARACTER_ZONE_RANKINGS = /* GraphQL */ `
  query CharacterZoneRankings(
    $name: String!
    $server: String!
    $region: String!
    $zoneId: Int!
    $difficulty: Int!
    $metric: CharacterPageRankingMetricType
  ) {
    characterData {
      character(name: $name, serverSlug: $server, serverRegion: $region) {
        name
        classID
        zoneRankings(zoneID: $zoneId, difficulty: $difficulty, metric: $metric)
      }
    }
  }
`;

// ---- Response types ----

export interface GuildByIdResponse {
  guildData: {
    guild: {
      id: number;
      name: string;
      faction: { name: string } | null;
      server: { name: string; slug: string; region: { slug: string } };
    } | null;
  };
}

export interface ZoneWithEncountersResponse {
  worldData: {
    zone: {
      id: number;
      name: string;
      expansion: { name: string } | null;
      encounters: Array<{ id: number; name: string }>;
    } | null;
  };
}

// --- M3 JSON-scalar payload types (shapes validated in M3 probes) ---

export interface ProgressRaceResponse {
  progressRaceData: {
    progressRace: Array<{
      id: number;
      name: string;
      encounters: Array<{
        id: number; // WCL encounter id
        name: string;
        isKilled: boolean;
        killedAtTimestamp: number | null; // epoch ms; null if never killed
        pullCount: number;
      }>;
    }> | null;
  };
}

export interface ReportFight {
  id: number;
  name: string;
  encounterID: number;
  difficulty: number;
  kill: boolean | null;
  startTime: number; // ms offset into the report
  endTime: number;
}

export interface GuildReportsResponse {
  reportData: {
    reports: {
      total: number;
      per_page: number;
      current_page: number;
      has_more_pages: boolean;
      data: Array<{
        code: string;
        startTime: number; // epoch ms
        endTime: number;
        title: string;
        fights: ReportFight[];
      }>;
    };
  };
}

// table is a JSON scalar; we type only the fields we use.
export interface TableActor {
  name: string;
  id: number; // fight-local id
  guid: number; // actor GUID
  type: string; // class, e.g. "Rogue"
  server?: string;
  specs?: Array<{ spec: string; role: string }>;
}
export interface TableDeathEvent {
  name: string;
  id: number;
  guid: number;
  type: string;
  server?: string;
  deathTime: number; // ms from fight start
}
// playerDetails carries per-player server + region (composition does NOT) — M3 finding.
export interface PlayerDetail {
  name: string;
  id: number;
  guid: number;
  type: string; // class
  server: string;
  region: string;
  specs?: string[];
}
export interface ReportTableResponse {
  reportData: {
    report: {
      table: {
        data: {
          composition: TableActor[];
          deathEvents: TableDeathEvent[];
          playerDetails?: {
            dps?: PlayerDetail[];
            tanks?: PlayerDetail[];
            healers?: PlayerDetail[];
          };
          totalTime?: number;
        };
      };
    };
  };
}

// rankings is a JSON scalar; one data[] entry per fight.
export interface RankingCharacter {
  name: string;
  server: { name: string; region: string } | null;
  class: string;
  spec: string;
  amount: number;
  rankPercent: number | null;
  bracketPercent: number | null;
}
export interface RankingFight {
  fightID: number;
  encounter: { id: number; name: string };
  difficulty: number;
  kill: number; // 1/0
  roles: {
    tanks?: { characters: RankingCharacter[] };
    healers?: { characters: RankingCharacter[] };
    dps?: { characters: RankingCharacter[] };
  };
}
export interface ReportRankingsResponse {
  reportData: {
    report: {
      rankings: { data: RankingFight[] };
    };
  };
}

// characterData.character.zoneRankings JSON shape (M3-validated).
export interface ZoneRankingEncounter {
  encounter: { id: number; name: string };
  rankPercent: number | null; // best %
  medianPercent: number | null;
  bestAmount: number | null;
  totalKills: number;
  bestSpec: string | null;
  metric?: string;
}
export interface CharacterZoneRankingsResponse {
  characterData: {
    character: {
      name: string;
      classID: number;
      zoneRankings: {
        bestPerformanceAverage: number | null;
        medianPerformanceAverage: number | null;
        metric: string | null;
        rankings: ZoneRankingEncounter[];
      };
    } | null;
  };
}
