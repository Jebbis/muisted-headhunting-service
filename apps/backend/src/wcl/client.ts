// graphql-request client for the WCL v2 public API. Attaches a fresh (cached) bearer token
// per request and provides a small wrapper that also logs remaining rate-limit budget.
import { GraphQLClient } from "graphql-request";
import { getAccessToken } from "./auth.js";

const WCL_GRAPHQL_URL = "https://www.warcraftlogs.com/api/v2/client";

export async function wclRequest<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const token = await getAccessToken();
  const client = new GraphQLClient(WCL_GRAPHQL_URL, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return client.request<T>(query, variables);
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
