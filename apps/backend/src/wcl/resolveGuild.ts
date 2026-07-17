// Resolve a guild by name + realm + region and upsert it as a tracked (pending) guild.
// "Resolve IDs now, ingest on demand" (M4 decision): this is cheap (~1 pt) and does NOT
// fetch pulls/parses — ingestion happens later via the scripts / scheduler.
import { prisma } from "../db.js";
import { wclRequest } from "./client.js";

const GUILD_BY_NAME = /* GraphQL */ `
  query GuildByName($name: String!, $server: String!, $region: String!) {
    guildData {
      guild(name: $name, serverSlug: $server, serverRegion: $region) {
        id
        name
        faction { name }
        server { name slug region { slug } }
      }
    }
  }
`;

interface GuildByNameResponse {
  guildData: {
    guild: {
      id: number;
      name: string;
      faction: { name: string } | null;
      server: { name: string; slug: string; region: { slug: string } };
    } | null;
  };
}

// Convert a realm display name to a WCL slug: lowercase, spaces->hyphens, drop apostrophes.
export function slugifyRealm(realm: string): string {
  return realm
    .trim()
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\s+/g, "-");
}

export interface ResolvedGuild {
  id: number; // our DB id
  wclId: number;
  name: string;
  serverSlug: string;
  region: string;
  created: boolean;
}

// Resolve by name/realm/region and upsert. Throws if WCL can't find the guild.
export async function addGuildByName(
  name: string,
  realm: string,
  region = "EU",
): Promise<ResolvedGuild> {
  const server = slugifyRealm(realm);
  const res = await wclRequest<GuildByNameResponse>(GUILD_BY_NAME, {
    name,
    server,
    region,
  });
  const g = res.guildData.guild;
  if (!g) throw new Error(`WCL could not find guild "${name}" on ${server}-${region}`);

  return upsertResolved(g);
}

// Resolve by a known WCL guild id.
const GUILD_BY_ID = /* GraphQL */ `
  query GuildById($id: Int!) {
    guildData {
      guild(id: $id) { id name faction { name } server { name slug region { slug } } }
    }
  }
`;
export async function addGuildByWclId(wclId: number): Promise<ResolvedGuild> {
  const res = await wclRequest<GuildByNameResponse>(GUILD_BY_ID, { id: wclId });
  const g = res.guildData.guild;
  if (!g) throw new Error(`WCL could not find guild id ${wclId}`);
  return upsertResolved(g);
}

async function upsertResolved(g: GuildByNameResponse["guildData"]["guild"]): Promise<ResolvedGuild> {
  if (!g) throw new Error("no guild");
  const existing = await prisma.guild.findUnique({ where: { wclId: g.id } });
  const row = await prisma.guild.upsert({
    where: { wclId: g.id },
    create: {
      wclId: g.id,
      name: g.name,
      serverSlug: g.server.slug,
      region: g.server.region.slug,
      faction: g.faction?.name ?? null,
      trackingStatus: "pending", // ingestion happens later
    },
    update: {
      name: g.name,
      serverSlug: g.server.slug,
      region: g.server.region.slug,
      faction: g.faction?.name ?? null,
    },
  });
  return {
    id: row.id,
    wclId: row.wclId,
    name: row.name,
    serverSlug: row.serverSlug,
    region: row.region,
    created: !existing,
  };
}
