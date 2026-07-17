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
