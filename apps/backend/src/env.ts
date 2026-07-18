// Validated environment (start.md §13: fail fast if WCL creds are missing).
import { config as loadDotenv } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { z } from "zod";

// Load the workspace-root .env regardless of cwd (npm workspace scripts run from
// apps/backend, but .env lives at the repo root as the single source of truth).
// In production the container provides env directly and this file simply won't exist.
const here = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(here, "../../../.env") });

const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  WCL_CLIENT_ID: z.string().min(1, "WCL_CLIENT_ID is required"),
  WCL_CLIENT_SECRET: z.string().min(1, "WCL_CLIENT_SECRET is required"),
  FETCH_CRON: z.string().default("0 6 * * *"),
  // Curated raid tiers to track, as a comma-separated list of WCL zone ids (e.g. "54,52").
  // Frontend management arrives in M7; for now this seed config drives tier sync + ingestion.
  TRACKED_ZONE_IDS: z
    .string()
    .default("54")
    .transform((s) =>
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => Number(x)),
    )
    .pipe(z.array(z.number().int().positive()).min(1)),
  BACKFILL_TIERS: z.coerce.number().int().positive().default(3),
  // Persistent backfill worker: when true, runs in-process and continuously drains pending
  // guilds. Off by default (use `npm run backfill` manually during dev).
  BACKFILL_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  // Idle poll interval (seconds) when no guilds are pending.
  BACKFILL_POLL_SECONDS: z.coerce.number().int().positive().default(300),
  // Daily scheduler: when true, node-cron refreshes active guilds on FETCH_CRON in-process.
  SCHEDULER_ENABLED: z
    .string()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  RATE_LIMIT_FLOOR: z.coerce.number().int().nonnegative().default(300),
  DEATH_CUTOFF_AFTER: z.coerce.number().int().positive().default(2),
  DEATH_MASS_COUNT: z.coerce.number().int().positive().default(5),
  DEATH_MASS_WINDOW_MS: z.coerce.number().int().positive().default(3000),
  DEATH_DIFFICULTY: z.coerce.number().int().positive().default(5),
  PORT: z.coerce.number().int().positive().default(3001),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
