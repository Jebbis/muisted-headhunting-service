// Fastify bootstrap. Later milestones add cron (M5) + backfill worker (M4) here.
import { env } from "./env.js";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { healthRoutes } from "./routes/health.js";
import { tierRoutes } from "./routes/tiers.js";
import { guildRoutes } from "./routes/guilds.js";
import { playerRoutes } from "./routes/players.js";
import { leaderboardRoutes } from "./routes/leaderboards.js";
import { startBackfillWorker, stopBackfill } from "./jobs/backfill.js";
import { startScheduler, stopScheduler } from "./jobs/scheduler.js";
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

  // POST /api/guilds is registered by guildRoutes (TODO(auth) guard marked there).

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info(`${signal} received, shutting down`);
    stopBackfill();
    stopScheduler();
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

  // Backfill worker: persistent loop that drains pending guilds (gated by BACKFILL_ENABLED).
  if (env.BACKFILL_ENABLED) {
    app.log.info("BACKFILL_ENABLED=true — starting backfill worker");
    void startBackfillWorker();
  } else {
    app.log.info("BACKFILL_ENABLED=false — backfill worker idle (use `npm run backfill`)");
  }

  // Daily scheduler: refreshes active guilds on FETCH_CRON (gated by SCHEDULER_ENABLED).
  if (env.SCHEDULER_ENABLED) {
    app.log.info(`SCHEDULER_ENABLED=true — starting scheduler on "${env.FETCH_CRON}"`);
    startScheduler();
  } else {
    app.log.info("SCHEDULER_ENABLED=false — scheduler idle (use `npm run refresh`)");
  }
}

void main();
