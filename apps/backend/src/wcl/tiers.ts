// Sync the curated set of tracked raid tiers (TRACKED_ZONE_IDS) from WCL into our Tier +
// Encounter tables. Tiers are NOT auto-discovered from all of worldData — the "Complete
// Raids" aggregates (zone ids 500+) and Mythic+ season zones would pollute the catalog.
// Instead we fetch name + boss encounters for exactly the zone ids we choose to track.
import { prisma } from "../db.js";
import { env } from "../env.js";
import { wclRequest } from "./client.js";
import {
  ZONE_WITH_ENCOUNTERS,
  type ZoneWithEncountersResponse,
} from "./queries.js";

export interface SyncedTier {
  wclZoneId: number;
  name: string;
  encounterCount: number;
}

// Fetch and upsert one tracked tier (zone) and its encounters. Idempotent (start.md §13).
export async function syncTier(zoneId: number): Promise<SyncedTier> {
  const res = await wclRequest<ZoneWithEncountersResponse>(ZONE_WITH_ENCOUNTERS, {
    id: zoneId,
  });
  const zone = res.worldData.zone;
  if (!zone) {
    throw new Error(`WCL returned no zone for id ${zoneId}`);
  }

  // sortOrder: use the zone id so higher zone id = newer tier (verified in M2).
  const tier = await prisma.tier.upsert({
    where: { wclZoneId: zone.id },
    create: {
      wclZoneId: zone.id,
      name: zone.name,
      expansion: zone.expansion?.name ?? null,
      sortOrder: zone.id,
      tracked: true,
    },
    update: {
      name: zone.name,
      expansion: zone.expansion?.name ?? null,
      tracked: true,
    },
  });

  // Upsert encounters, preserving boss order from the API.
  let order = 0;
  for (const enc of zone.encounters) {
    await prisma.encounter.upsert({
      where: { wclId: enc.id },
      create: { wclId: enc.id, name: enc.name, tierId: tier.id, sortOrder: order },
      update: { name: enc.name, tierId: tier.id, sortOrder: order },
    });
    order += 1;
  }

  return {
    wclZoneId: zone.id,
    name: zone.name,
    encounterCount: zone.encounters.length,
  };
}

// Sync all tracked tiers from env.TRACKED_ZONE_IDS. Sequential to respect the rate limit.
export async function syncTrackedTiers(): Promise<SyncedTier[]> {
  const results: SyncedTier[] = [];
  for (const zoneId of env.TRACKED_ZONE_IDS) {
    results.push(await syncTier(zoneId));
  }
  return results;
}
