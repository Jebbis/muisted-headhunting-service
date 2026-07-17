import type { FastifyInstance } from "fastify";
import type { PlayerDetailResponse, PlayerTierRow, Metric } from "@wcl/shared";
import { prisma } from "../db.js";
import { computeDeaths } from "../death/compute.js";
import { deathSettingsFromQuery, toSharedTier, toPlayerSummary } from "./helpers.js";

export async function playerRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/players/:id — a player's history grouped by tier, with per-boss parse + death.
  app.get<{
    Params: { id: string };
    Querystring: Record<string, string>;
  }>("/api/players/:id", async (req, reply): Promise<PlayerDetailResponse | void> => {
    const playerId = Number(req.params.id);
    const player = await prisma.player.findUnique({ where: { id: playerId } });
    if (!player) {
      reply.code(404);
      return reply.send({ error: "player not found" }) as unknown as void;
    }

    const settings = deathSettingsFromQuery(req.query);

    // Every (guild, tier) this player was a member of.
    const memberships = await prisma.membership.findMany({
      where: { playerId },
      include: {
        tier: { include: { encounters: true } },
        guild: true,
      },
      orderBy: { tier: { sortOrder: "desc" } },
    });

    const tiers: PlayerTierRow[] = [];
    for (const m of memberships) {
      // per-boss parses for this player+tier
      const parses = await prisma.parse.findMany({
        where: { playerId, tierId: m.tierId },
      });
      const parseByEnc = new Map(parses.map((p) => [p.encounterId, p]));

      // death metric: overall + per boss
      const overall = await computeDeaths(m.guildId, m.tierId, { settings });
      const overallStat = overall.byPlayer.get(playerId);

      const bosses = [];
      for (const enc of m.tier.encounters.slice().sort((a, b) => a.sortOrder - b.sortOrder)) {
        const bossDeaths = await computeDeaths(m.guildId, m.tierId, {
          encounterId: enc.wclId,
          settings,
        });
        const bd = bossDeaths.byPlayer.get(playerId);
        const parse = parseByEnc.get(enc.wclId);
        bosses.push({
          encounterId: enc.wclId,
          encounterName: enc.name,
          parse: parse
            ? {
                encounterId: parse.encounterId,
                encounterName: parse.encounterName,
                metric: parse.metric as Metric,
                specName: parse.specName,
                bestPercent: parse.bestPercent,
                totalKills: parse.totalKills,
              }
            : null,
          death: bd
            ? {
                pullsPresent: bd.pullsPresent,
                countedDeaths: bd.countedDeaths,
                diedFirst: bd.diedFirst,
                deathRate: bd.deathRate,
              }
            : { pullsPresent: 0, countedDeaths: 0, diedFirst: 0, deathRate: null },
        });
      }

      tiers.push({
        tier: toSharedTier(m.tier),
        guild: { id: m.guild.id, name: m.guild.name },
        parseAvg: m.bestAvg,
        deathOverall: overallStat
          ? {
              pullsPresent: overallStat.pullsPresent,
              countedDeaths: overallStat.countedDeaths,
              diedFirst: overallStat.diedFirst,
              deathRate: overallStat.deathRate,
            }
          : { pullsPresent: 0, countedDeaths: 0, diedFirst: 0, deathRate: null },
        bosses,
      });
    }

    return {
      player: toPlayerSummary(player),
      deathSettings: settings,
      tiers,
    };
  });
}
