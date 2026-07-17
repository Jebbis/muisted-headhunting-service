// graphql-request client for the WCL v2 public API. Attaches a fresh (cached) bearer token
// per request and provides a small wrapper that also logs remaining rate-limit budget.
import { GraphQLClient } from "graphql-request";
import { getAccessToken } from "./auth.js";

const WCL_GRAPHQL_URL = "https://www.warcraftlogs.com/api/v2/client";

// Max attempts on a retryable error (429 rate limit, or transient 5xx server error) before
// giving up. This is a stopgap for scripts; M4's backfill worker adds proactive floor-based
// pausing so we never hit 429 in the first place.
const MAX_RETRIES = 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function wclRequest<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  let attempt = 0;
  for (;;) {
    const token = await getAccessToken();
    const client = new GraphQLClient(WCL_GRAPHQL_URL, {
      headers: { Authorization: `Bearer ${token}` },
    });
    try {
      return await client.request<T>(query, variables);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      // 429 = rate limited (long backoff). 5xx = transient WCL server error (short backoff).
      const isRetryable = status === 429 || (status != null && status >= 500);
      if (isRetryable && attempt < MAX_RETRIES) {
        attempt += 1;
        const base = status === 429 ? 30_000 : 3_000; // 5xx recovers fast; rate limit is slow
        const waitMs = base * 2 ** (attempt - 1);
        console.warn(
          `[wcl] ${status} — waiting ${Math.round(waitMs / 1000)}s (retry ${attempt}/${MAX_RETRIES})`,
        );
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }
}

export interface RateLimitData {
  limitPerHour: number;
  pointsSpentThisHour: number;
  pointsResetIn: number; // seconds until the hourly budget resets
}

// Query current rate-limit budget. Cheap; call after ingestion batches (start.md §3).
export async function getRateLimitData(): Promise<RateLimitData> {
  const data = await wclRequest<{ rateLimitData: RateLimitData }>(`
    query {
      rateLimitData {
        limitPerHour
        pointsSpentThisHour
        pointsResetIn
      }
    }
  `);
  return data.rateLimitData;
}

export function logRateLimit(label: string, r: RateLimitData): void {
  const remaining = r.limitPerHour - r.pointsSpentThisHour;
  console.log(
    `[rate-limit ${label}] spent ${r.pointsSpentThisHour}/${r.limitPerHour} ` +
      `(${remaining} remaining, resets in ${r.pointsResetIn}s)`,
  );
}
