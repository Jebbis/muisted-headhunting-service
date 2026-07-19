import type { FastifyInstance } from "fastify";
import type { LeaderboardResponse, LeaderboardEntry } from "@wcl/shared";
import { prisma } from "../db.js";
import { computeDeaths } from "../death/compute.js";
import { deathSettingsFromQuery, toSharedTier, toPlayerSummary } from "./helpers.js";
import { cached } from "./cache.js";

// Min progress pulls for a player's death rate to count on the board (fairness — a 3-pull
// player with 0 deaths shouldn't top "least deaths").
const MIN_PULLS = 20;

// Leaderboard recomputes every guild's death metric — expensive. Cache the result per
// (tier + death settings) for a short window; data only changes when ingestion runs.
const LEADERBOARD_TTL_MS = 5 * 60 * 1000;

export async function leaderboardRoutes(app: FastifyInstance): Promise<void> {
  // GET /api/leaderboards?tier=<tierId>&cutoff=&massCount=&massWindow=
  // One combined list: each player's tier parse avg + pull-weighted death metric, with guild
  // attribution. The client sorts by whichever column it wants (parse or death).
  app.get<{ Querystring: Record<string, string> }>(
    "/api/leaderboards",
    async (req, reply): Promise<LeaderboardResponse | void> => {
      const settings = deathSettingsFromQuery(req.query);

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

      // Cache key: tier + the death settings that affect the computed metric.
      const key = `lb:${tierId}:${settings.cutoffAfterDeaths}:${settings.massDeathCount}:${settings.massDeathWindowMs}`;
      const entries = await cached<LeaderboardEntry[]>(key, LEADERBOARD_TTL_MS, async () => {
        // Parse avg per (player, guild) from memberships.
        const memberships = await prisma.membership.findMany({
          where: { tierId: tierId! },
          include: { player: true, guild: true },
        });

        // Death metric per guild in this tier (computed once per guild, indexed by player).
        const guildIds = [...new Set(memberships.map((m) => m.guildId))];
        const deathByGuildPlayer = new Map<string, LeaderboardEntry["death"]>();
        for (const gid of guildIds) {
          const comp = await computeDeaths(gid, tierId!, { settings });
          for (const s of comp.byPlayer.values()) {
            deathByGuildPlayer.set(`${gid}:${s.playerId}`, {
              pullsPresent: s.pullsPresent,
              countedDeaths: s.countedDeaths,
              diedFirst: s.diedFirst,
              deathRate: s.pullsPresent >= MIN_PULLS ? s.deathRate : null,
            });
          }
        }

        const rows: LeaderboardEntry[] = memberships.map((m) => ({
          player: toPlayerSummary(m.player),
          guild: { id: m.guild.id, name: m.guild.name },
          parseAvg: m.bestAvg,
          death:
            deathByGuildPlayer.get(`${m.guildId}:${m.playerId}`) ??
            { pullsPresent: 0, countedDeaths: 0, diedFirst: 0, deathRate: null },
        }));
        // Default order: best parse first (client can re-sort).
        rows.sort((a, b) => (b.parseAvg ?? -1) - (a.parseAvg ?? -1));
        return rows;
      });

      return { tier: toSharedTier(tier), deathSettings: settings, entries };
    },
  );
}
