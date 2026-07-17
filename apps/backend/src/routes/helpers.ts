// Shared helpers for read routes.
import type { DeathSettings } from "@wcl/shared";
import type { Tier as SharedTier, PlayerSummary, Role } from "@wcl/shared";
import { resolveDeathSettings } from "../death/compute.js";

// Parse optional ?cutoff=&massCount=&massWindow= into resolved death settings (env fallback).
export function deathSettingsFromQuery(q: Record<string, unknown>): DeathSettings {
  const num = (v: unknown): number | undefined => {
    if (v == null) return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };
  return resolveDeathSettings({
    cutoffAfterDeaths: num(q.cutoff),
    massDeathCount: num(q.massCount),
    massDeathWindowMs: num(q.massWindow),
  });
}

// Map a Prisma tier (with encounters) to the shared Tier shape.
export function toSharedTier(t: {
  id: number;
  wclZoneId: number;
  name: string;
  expansion: string | null;
  sortOrder: number;
  encounters?: Array<{ wclId: number; name: string; sortOrder: number }>;
}): SharedTier {
  return {
    id: t.id,
    wclZoneId: t.wclZoneId,
    name: t.name,
    expansion: t.expansion,
    sortOrder: t.sortOrder,
    encounters: (t.encounters ?? [])
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((e) => ({ wclId: e.wclId, name: e.name, sortOrder: e.sortOrder })),
  };
}

export function toPlayerSummary(p: {
  id: number;
  name: string;
  classSlug: string | null;
  server: string | null;
  role: string | null;
}): PlayerSummary {
  return {
    id: p.id,
    name: p.name,
    classSlug: p.classSlug,
    server: p.server,
    role: (p.role as Role | null) ?? null,
  };
}
