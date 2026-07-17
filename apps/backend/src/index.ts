// Fastify bootstrap. Later milestones add cron (M5) + backfill worker (M4) here.
import { env } from "./env.js";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { healthRoutes } from "./routes/health.js";
import { tierRoutes } from "./routes/tiers.js";
import { guildRoutes } from "./routes/guilds.js";
import { playerRoutes } from "./routes/players.js";
import { leaderboardRoutes } from "./routes/leaderboards.js";
import { disconnectDb } from "./db.js";

async function main(): Promise<void> {
  const app = Fastify({ logger: true });

  // Dev SPA runs on a different port; production is same-origin behind Caddy.
  await app.register(cors, { origin: true });

  await app.register(healthRoutes);

  // M6 read API (Postgres only; never calls WCL).
  await app.register(tierRoutes);
  await app.register(guildRoutes);
  await app.register(playerRoutes);
  await app.register(leaderboardRoutes);

  // TODO(M4): register write routes (POST /api/guilds) behind a future auth guard.
  // TODO(M4): start backfill worker.  TODO(M5): start node-cron scheduler.

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    await disconnectDb();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await app.listen({ port: env.PORT, host: "0.0.0.0" });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

void main();
