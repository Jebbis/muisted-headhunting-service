import type { FastifyInstance } from "fastify";
import type { LeaderboardResponse, LeaderboardEntry, LeaderboardMetric } from "@wcl/shared";
import { prisma } from "../db.js";
import { computeDeaths } from "../death/compute.js";
import { deathSettingsFromQuery, toSharedTier, toPlayerSummary } from "./helpers.js";

export async function leaderboardRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/leaderboards?tier=<tierId>&metric=parses|deaths&limit=<n>&cutoff=&massCount=&massWindow=
  // Global top players across all tracked guilds, per tier. Each entry carries the guild
  // the player earned it with (death-metric.md leaderboard rule).
  app.get<{ Querystring: Record<string, string> }>(
    "/api/leaderboards",
    async (req, reply): Promise<LeaderboardResponse | void> => {
      const metric = (req.query.metric === "deaths" ? "deaths" : "parses") as LeaderboardMetric;
      const limit = req.query.limit ? Math.min(Number(req.query.limit), 100) : 25;
      const settings = deathSettingsFromQuery(req.query);

      // tier: query param, else newest tracked tier.
      let tierId = req.query.tier ? Number(req.query.tier) : null;
      if (tierId == null) {
        const t = await prisma.tier.findFirst({
          where: { tracked: true },
          orderBy: { sortOrder: "desc" },
        });
        tierId = t?.id ?? null;
      }
      if (tierId == null) {
        reply.code(404);
        return reply.send({ error: "no tracked tier" }) as unknown as void;
      }
      const tier = await prisma.tier.findUnique({
        where: { id: tierId },
        include: { encounters: true },
      });
      if (!tier) {
        reply.code(404);
        return reply.send({ error: "tier not found" }) as unknown as void;
      }

      let entries: LeaderboardEntry[] = [];

      if (metric === "parses") {
        // Best tier parse average per player (Membership.bestAvg), with guild attribution.
        const memberships = await prisma.membership.findMany({
          where: { tierId, bestAvg: { not: null } },
          include: { player: true, guild: true },
          orderBy: { bestAvg: "desc" },
          take: limit,
        });
        entries = memberships.map((m, i) => ({
          rank: i + 1,
          player: toPlayerSummary(m.player),
          guild: { id: m.guild.id, name: m.guild.name },
          value: m.bestAvg ?? 0,
          detail: null,
        }));
      } else {
        // Deaths: compute per guild in this tier, merge, rank by deathRate desc.
        const guilds = await prisma.membership.findMany({
          where: { tierId },
          distinct: ["guildId"],
          select: { guildId: true },
        });
        const rows: Array<{ playerId: number; guildId: number; rate: number; stat: LeaderboardEntry["detail"] }> = [];
        for (const g of guilds) {
          const comp = await computeDeaths(g.guildId, tierId, { settings });
          for (const s of comp.byPlayer.values()) {
            if (s.deathRate == null || s.pullsPresent < 20) continue; // ignore tiny samples
            rows.push({
              playerId: s.playerId,
              guildId: g.guildId,
              rate: s.deathRate,
              stat: {
                pullsPresent: s.pullsPresent,
                countedDeaths: s.countedDeaths,
                diedFirst: s.diedFirst,
                deathRate: s.deathRate,
              },
            });
          }
        }
        rows.sort((a, b) => b.rate - a.rate);
        const top = rows.slice(0, limit);
        const players = await prisma.player.findMany({ where: { id: { in: top.map((r) => r.playerId) } } });
        const guildRows = await prisma.guild.findMany({ where: { id: { in: top.map((r) => r.guildId) } } });
        const pById = new Map(players.map((p) => [p.id, p]));
        const gById = new Map(guildRows.map((g) => [g.id, g]));
        entries = top.map((r, i) => ({
          rank: i + 1,
          player: toPlayerSummary(pById.get(r.playerId)!),
          guild: { id: r.guildId, name: gById.get(r.guildId)?.name ?? "?" },
          value: r.rate,
          detail: r.stat,
        }));
      }

      return { tier: toSharedTier(tier), metric, deathSettings: settings, entries };
    },
  );
}
