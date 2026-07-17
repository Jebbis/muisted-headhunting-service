// Typed fetch wrappers to our backend. The SPA only ever calls our own /api — never WCL.
import type {
  HealthResponse,
  TiersResponse,
  GuildListResponse,
  GuildDetailResponse,
  PlayerDetailResponse,
  LeaderboardResponse,
  LeaderboardMetric,
  DeathSettings,
} from "@wcl/shared";

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path} → ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

// Serialize optional death-setting overrides into query params.
function deathQuery(s?: Partial<DeathSettings>): string {
  const p = new URLSearchParams();
  if (s?.cutoffAfterDeaths != null) p.set("cutoff", String(s.cutoffAfterDeaths));
  if (s?.massDeathCount != null) p.set("massCount", String(s.massDeathCount));
  if (s?.massDeathWindowMs != null) p.set("massWindow", String(s.massDeathWindowMs));
  return p.toString();
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status}`);
  return data as T;
}

export const api = {
  health: () => getJson<HealthResponse>("/api/health"),
  tiers: () => getJson<TiersResponse>("/api/tiers"),
  guilds: () => getJson<GuildListResponse>("/api/guilds"),

  addGuild: (body: { name: string; realm: string; region?: string }) =>
    postJson<{ id: number; wclId: number; name: string; created: boolean }>("/api/guilds", body),

  guild: (
    id: number,
    opts?: { tierId?: number; encounterId?: number; settings?: Partial<DeathSettings> },
  ) => {
    const p = new URLSearchParams(deathQuery(opts?.settings));
    if (opts?.tierId != null) p.set("tier", String(opts.tierId));
    if (opts?.encounterId != null) p.set("encounter", String(opts.encounterId));
    const qs = p.toString();
    return getJson<GuildDetailResponse>(`/api/guilds/${id}${qs ? `?${qs}` : ""}`);
  },

  player: (id: number, settings?: Partial<DeathSettings>) => {
    const qs = deathQuery(settings);
    return getJson<PlayerDetailResponse>(`/api/players/${id}${qs ? `?${qs}` : ""}`);
  },

  leaderboard: (
    metric: LeaderboardMetric,
    opts?: { tierId?: number; limit?: number; settings?: Partial<DeathSettings> },
  ) => {
    const p = new URLSearchParams(deathQuery(opts?.settings));
    p.set("metric", metric);
    if (opts?.tierId != null) p.set("tier", String(opts.tierId));
    if (opts?.limit != null) p.set("limit", String(opts.limit));
    return getJson<LeaderboardResponse>(`/api/leaderboards?${p.toString()}`);
  },
};
