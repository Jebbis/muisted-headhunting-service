import type { FastifyInstance } from "fastify";
import type {
  GuildListResponse,
  GuildDetailResponse,
  GuildPlayerRow,
  TrackingStatus,
} from "@wcl/shared";
import { prisma } from "../db.js";
import { computeDeaths } from "../death/compute.js";
import { addGuildByName, addGuildByWclId } from "../wcl/resolveGuild.js";
import { deathSettingsFromQuery, toSharedTier, toPlayerSummary } from "./helpers.js";

export async function guildRoutes(app: FastifyInstance): Promise<void> {
  // POST /api/guilds — add a guild to track by name+realm(+region) or by wclId.
  // Resolves against WCL and stores as "pending"; does NOT ingest here (M4 decision).
  // TODO(auth): guard this mutating route behind a requireAuth hook when auth lands (start.md §5).
  app.post<{
    Body: { name?: string; realm?: string; region?: string; wclId?: number };
  }>("/api/guilds", async (req, reply) => {
    const { name, realm, region, wclId } = req.body ?? {};
    try {
      let result;
      if (wclId != null) {
        result = await addGuildByWclId(Number(wclId));
      } else if (name && realm) {
        result = await addGuildByName(name, realm, region ?? "EU");
      } else {
        reply.code(400);
        return { error: "provide either wclId, or name + realm" };
      }
      reply.code(result.created ? 201 : 200);
      return result;
    } catch (err) {
      reply.code(404);
      return { error: (err as Error).message };
    }
  });

  // GET /api/guilds — list of tracked guilds.
  app.get("/api/guilds", async (): Promise<GuildListResponse> => {
    const guilds = await prisma.guild.findMany({ orderBy: { name: "asc" } });
    return guilds.map((g) => ({
      id: g.id,
      wclId: g.wclId,
      name: g.name,
      serverSlug: g.serverSlug,
      region: g.region,
      faction: g.faction,
      trackingStatus: g.trackingStatus as TrackingStatus,
      lastFetchedAt: g.lastFetchedAt ? g.lastFetchedAt.toISOString() : null,
    }));
  });

  // GET /api/guilds/:id?tier=<tierId>&encounter=<encId>&cutoff=&massCount=&massWindow=
  // Players who raided in the guild for the tier, with death metric (tier or boss scoped)
  // + tier parse average. Death metric computed on read with the given/overridden settings.
  app.get<{
    Params: { id: string };
    Querystring: Record<string, string>;
  }>("/api/guilds/:id", async (req, reply): Promise<GuildDetailResponse | void> => {
    const guildId = Number(req.params.id);
    const guild = await prisma.guild.findUnique({ where: { id: guildId } });
    if (!guild) {
      reply.code(404);
      return reply.send({ error: "guild not found" }) as unknown as void;
    }

    // Choose tier: query param, else the newest tier this guild has memberships in.
    let tierId = req.query.tier ? Number(req.query.tier) : null;
    if (tierId == null) {
      const anyMembership = await prisma.membership.findFirst({
        where: { guildId },
        include: { tier: true },
        orderBy: { tier: { sortOrder: "desc" } },
      });
      tierId = anyMembership?.tierId ?? null;
    }

    const settings = deathSettingsFromQuery(req.query);

    if (tierId == null) {
      // No data yet for this guild.
      return {
        guild: {
          id: guild.id,
          wclId: guild.wclId,
          name: guild.name,
          serverSlug: guild.serverSlug,
          region: guild.region,
          faction: guild.faction,
          trackingStatus: guild.trackingStatus as TrackingStatus,
          lastFetchedAt: guild.lastFetchedAt ? guild.lastFetchedAt.toISOString() : null,
        },
        tier: null,
        encounterId: null,
        totalPulls: 0,
        excludedPulls: 0,
        avgDeathRate: null,
        deathSettings: settings,
        players: [],
      };
    }

    const tier = await prisma.tier.findUnique({
      where: { id: tierId },
      include: { encounters: true },
    });
    const encounterId = req.query.encounter ? Number(req.query.encounter) : undefined;

    // Death metric for the chosen scope.
    const deaths = await computeDeaths(guildId, tierId, { encounterId, settings });

    // Roster: players with a membership in this guild+tier, plus their tier parse avg.
    const memberships = await prisma.membership.findMany({
      where: { guildId, tierId },
      include: { player: true },
    });

    // Parse column: boss-specific bestPercent when a boss is selected, else tier average.
    const parseByPlayer = new Map<number, number | null>();
    if (encounterId != null) {
      const bossParses = await prisma.parse.findMany({
        where: { guildId, tierId, encounterId },
        select: { playerId: true, bestPercent: true },
      });
      for (const bp of bossParses) parseByPlayer.set(bp.playerId, bp.bestPercent);
    }

    const players: GuildPlayerRow[] = memberships.map((m) => {
      const d = deaths.byPlayer.get(m.playerId);
      return {
        player: toPlayerSummary(m.player),
        parseAvg:
          encounterId != null ? (parseByPlayer.get(m.playerId) ?? null) : m.bestAvg,
        death: d
          ? {
              pullsPresent: d.pullsPresent,
              countedDeaths: d.countedDeaths,
              diedFirst: d.diedFirst,
              deathRate: d.deathRate,
            }
          : { pullsPresent: 0, countedDeaths: 0, diedFirst: 0, deathRate: null },
      };
    });

    // Sort worst-death-rate first (most useful default for the guild view).
    players.sort((a, b) => (b.death.deathRate ?? -1) - (a.death.deathRate ?? -1));

    // Guild-wide death% for the scope: total counted deaths / total presences (pull-weighted,
    // so low-sample players don't distort it). null when there are no presences.
    let totalDeaths = 0;
    let totalPresences = 0;
    for (const p of players) {
      totalDeaths += p.death.countedDeaths;
      totalPresences += p.death.pullsPresent;
    }
    const avgDeathRate = totalPresences > 0 ? (totalDeaths / totalPresences) * 100 : null;

    return {
      guild: {
        id: guild.id,
        wclId: guild.wclId,
        name: guild.name,
        serverSlug: guild.serverSlug,
        region: guild.region,
        faction: guild.faction,
        trackingStatus: guild.trackingStatus as TrackingStatus,
        lastFetchedAt: guild.lastFetchedAt ? guild.lastFetchedAt.toISOString() : null,
      },
      tier: tier ? toSharedTier(tier) : null,
      encounterId: encounterId ?? null,
      totalPulls: deaths.totalPulls,
      excludedPulls: deaths.excludedPulls,
      avgDeathRate,
      deathSettings: settings,
      players,
    };
  });
}
