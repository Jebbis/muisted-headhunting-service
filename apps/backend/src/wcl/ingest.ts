// M3 ingestion, split into two INDEPENDENT phases so each can run on its own schedule and
// re-run without redoing the other's expensive work (start.md M3; user decision):
//
//   ingestDeaths(guild, tier)  -- the expensive phase (~1 table call/pull, ~10 pts each).
//     Fetches progress pulls, stores raw+unfiltered composition + deaths (death-metric.md
//     sections 2/0). Captures each player's real server from table.playerDetails.
//
//   ingestParses(guild, tier)  -- the cheap phase (~1 call/player). For every player known
//     in this guild+tier (from memberships), fetches characterData.zoneRankings using the
//     player's OWN stored server, and stores best% per boss + tier best-average.
//
// Both are idempotent (upsert + dedup). Players/memberships are created by whichever phase
// runs; running deaths first is recommended so parses have the roster + real servers.
//
// Duplicate logs (death-metric.md section 9): two uploaders can log the same raid night.
// Two fights are the SAME real pull when they share encounterId and their ABSOLUTE start
// times fall within DEDUP_WINDOW_MS; we keep the richer recording and skip the poorer.

import { prisma } from "../db.js";
import { env } from "../env.js";
import { wclRequest, getRateLimitData, logRateLimit } from "./client.js";
import {
  GUILD_BY_ID,
  PROGRESS_RACE,
  GUILD_REPORTS,
  REPORT_TABLE,
  CHARACTER_ZONE_RANKINGS,
  GUILD_ZONE_RANKING,
  type GuildByIdResponse,
  type ProgressRaceResponse,
  type GuildReportsResponse,
  type ReportTableResponse,
  type CharacterZoneRankingsResponse,
  type GuildZoneRankingResponse,
  type ReportFight,
  type PlayerDetail,
} from "./queries.js";

export interface DeathIngestSummary {
  guildId: number;
  tierId: number;
  progressPulls: number;
  duplicatePulls: number;
  players: number;
  deaths: number;
  skippedFights: number;
}

export interface ParseIngestSummary {
  guildId: number;
  tierId: number;
  playersChecked: number;
  playersWithParses: number;
  parses: number;
}

const DEDUP_WINDOW_MS = 30_000;

// Resolve (or create) the guild row + tier row for a WCL guild id + zone id.
async function resolveGuildAndTier(wclGuildId: number, wclZoneId: number) {
  const g = await wclRequest<GuildByIdResponse>(GUILD_BY_ID, { id: wclGuildId });
  const guild = g.guildData.guild;
  if (!guild) throw new Error(`WCL returned no guild for id ${wclGuildId}`);

  const guildRow = await prisma.guild.upsert({
    where: { wclId: guild.id },
    create: {
      wclId: guild.id,
      name: guild.name,
      serverSlug: guild.server.slug,
      region: guild.server.region.slug,
      faction: guild.faction?.name ?? null,
      trackingStatus: "active",
    },
    update: {
      name: guild.name,
      serverSlug: guild.server.slug,
      region: guild.server.region.slug,
      faction: guild.faction?.name ?? null,
    },
  });

  const tierRow = await prisma.tier.findUnique({ where: { wclZoneId } });
  if (!tierRow) {
    throw new Error(`Tier for zone ${wclZoneId} not synced -- run tier sync first`);
  }
  return { guildRow, tierRow, region: guild.server.region.slug };
}

// Upsert a Player keyed by NAME ONLY (death-metric.md section 8). server/region are stored
// when known (from playerDetails) but are NOT part of identity.
async function upsertPlayer(
  cache: Map<string, number>,
  name: string,
  server: string | null,
  region: string | null,
  classSlug: string | null,
  role: string | null = null,
): Promise<number> {
  const cached = cache.get(name);
  if (cached) return cached;
  const player = await prisma.player.upsert({
    where: { name },
    create: { name, server, region, classSlug, role },
    update: {
      ...(classSlug ? { classSlug } : {}),
      ...(server ? { server } : {}),
      ...(region ? { region } : {}),
      ...(role ? { role } : {}),
    },
  });
  cache.set(name, player.id);
  return player.id;
}

// ---------------------------------------------------------------------------
// PHASE 1: deaths (expensive)
// ---------------------------------------------------------------------------

export async function ingestDeaths(
  wclGuildId: number,
  wclZoneId: number,
): Promise<DeathIngestSummary> {
  const difficulty = env.DEATH_DIFFICULTY;
  const { guildRow, tierRow } = await resolveGuildAndTier(wclGuildId, wclZoneId);
  const guildDbId = guildRow.id;
  const tierDbId = tierRow.id;

  const playerCache = new Map<string, number>();
  const memberIds = new Set<number>();
  const summary: DeathIngestSummary = {
    guildId: guildDbId,
    tierId: tierDbId,
    progressPulls: 0,
    duplicatePulls: 0,
    players: 0,
    deaths: 0,
    skippedFights: 0,
  };

  const tierEncounters = await prisma.encounter.findMany({
    where: { tierId: tierDbId },
    select: { wclId: true },
  });
  const validEncounters = new Set(tierEncounters.map((e) => e.wclId));

  // first-kill timestamps -- zoneID + difficulty REQUIRED or it returns the wrong tier.
  const pr = await wclRequest<ProgressRaceResponse>(PROGRESS_RACE, {
    guildId: wclGuildId,
    zoneId: wclZoneId,
    difficulty,
  });
  const firstKill = new Map<number, number | null>();
  const isKilled = new Map<number, boolean>();
  const expectedPulls = new Map<number, number>(); // WCL's progress pull count per boss
  for (const e of pr.progressRaceData.progressRace?.[0]?.encounters ?? []) {
    firstKill.set(e.id, e.isKilled ? e.killedAtTimestamp : null);
    isKilled.set(e.id, !!e.isKilled);
    expectedPulls.set(e.id, e.pullCount ?? 0);
  }

  // Locked bosses: killed AND already captured -> no new progress pulls can exist, so we skip
  // their (expensive) death-table fetches entirely (per-boss lock, user decision). Parses are
  // handled by ingestParses and always refresh.
  const priorProgress = await prisma.bossProgress.findMany({
    where: { guildId: guildDbId, tierId: tierDbId },
  });
  const locked = new Set(
    priorProgress.filter((b) => b.killed && b.deathsCaptured).map((b) => b.encounterId),
  );
  const capturedThisRun = new Set<number>();

  // list reports (paginate)
  const reports: GuildReportsResponse["reportData"]["reports"]["data"] = [];
  let page = 1;
  for (;;) {
    const r = await wclRequest<GuildReportsResponse>(GUILD_REPORTS, {
      guildId: wclGuildId,
      zoneId: wclZoneId,
      difficulty,
      page,
    });
    reports.push(...r.reportData.reports.data);
    if (!r.reportData.reports.has_more_pages) break;
    page += 1;
  }

  for (const report of reports) {
    const progressFights: ReportFight[] = (report.fights ?? []).filter((f) => {
      if (!validEncounters.has(f.encounterID)) return false; // real boss of this tier only
      if (locked.has(f.encounterID)) return false; // killed + captured -> never refetch
      const fk = firstKill.get(f.encounterID);
      if (fk == null) return true; // never killed -> all pulls are progress
      return report.startTime + f.startTime <= fk; // before AND including the kill pull
    });
    if (progressFights.length === 0) continue;

    for (const fight of progressFights) {
      capturedThisRun.add(fight.encounterID);
      const absoluteStart = report.startTime + fight.startTime;
      const existing = await prisma.progressPull.findFirst({
        where: {
          encounterId: fight.encounterID,
          startTime: {
            gte: BigInt(absoluteStart - DEDUP_WINDOW_MS),
            lte: BigInt(absoluteStart + DEDUP_WINDOW_MS),
          },
        },
      });

      let table: ReportTableResponse;
      try {
        table = await wclRequest<ReportTableResponse>(REPORT_TABLE, {
          code: report.code,
          fightIDs: [fight.id],
        });
      } catch {
        summary.skippedFights += 1;
        continue;
      }
      const data = table.reportData.report.table?.data;
      if (!data) {
        summary.skippedFights += 1;
        continue;
      }

      // playerDetails carries server+region + role bucket; flatten into name -> {detail, role}.
      const details = new Map<string, { d: PlayerDetail; role: string }>();
      for (const [role, bucket] of [
        ["dps", data.playerDetails?.dps],
        ["tank", data.playerDetails?.tanks],
        ["healer", data.playerDetails?.healers],
      ] as const) {
        for (const pdd of bucket ?? []) details.set(pdd.name, { d: pdd, role });
      }
      const newDeaths = data.deathEvents?.length ?? 0;
      const newPresences = details.size || data.composition?.length || 0;

      if (existing) {
        summary.duplicatePulls += 1;
        if (newDeaths + newPresences <= existing.deathCount + existing.presenceCount) continue;
        await prisma.pullPresence.deleteMany({ where: { pullId: existing.id } });
        await prisma.pullDeath.deleteMany({ where: { pullId: existing.id } });
        await prisma.progressPull.update({
          where: { id: existing.id },
          data: {
            reportCode: report.code,
            fightId: fight.id,
            encounterName: fight.name,
            deathCount: newDeaths,
            presenceCount: newPresences,
          },
        });
        await writePullChildren(existing.id, data, details, playerCache, memberIds, summary);
        continue;
      }

      const pull = await prisma.progressPull.create({
        data: {
          guildId: guildDbId,
          tierId: tierDbId,
          encounterId: fight.encounterID,
          encounterName: fight.name,
          difficulty,
          reportCode: report.code,
          fightId: fight.id,
          startTime: BigInt(absoluteStart),
          deathCount: newDeaths,
          presenceCount: newPresences,
        },
      });
      summary.progressPulls += 1;
      await writePullChildren(pull.id, data, details, playerCache, memberIds, summary);
    }
  }

  // Membership rows (roster for this guild+tier). Parse phase fills in bestAvg later.
  for (const pid of memberIds) {
    await prisma.membership.upsert({
      where: {
        playerId_guildId_tierId: { playerId: pid, guildId: guildDbId, tierId: tierDbId },
      },
      create: { playerId: pid, guildId: guildDbId, tierId: tierDbId },
      update: {},
    });
  }

  // Update per-boss progress state. A boss is only "captured" (lockable) when our STORED pull
  // count has caught up with WCL's reported pullCount. Previously we trusted isKilled alone,
  // which could lock a killed boss whose final report wasn't in our fetch yet (WCL report-list
  // timing / a skipped table) — freezing an incomplete count forever (e.g. 28 stored vs 34).
  // Locking = killed && captured, so an incomplete killed boss stays unlocked and refetches
  // until it catches up. We record expectedPulls so recovery/inspection can compare later.
  for (const encId of validEncounters) {
    const prior = priorProgress.find((b) => b.encounterId === encId);
    const killed = isKilled.get(encId) ?? prior?.killed ?? false;
    const expected = expectedPulls.get(encId) ?? 0;

    let captured = prior?.deathsCaptured || locked.has(encId);
    if (!captured) {
      const stored = await prisma.progressPull.count({
        where: { guildId: guildDbId, tierId: tierDbId, encounterId: encId },
      });
      // Complete when stored >= WCL's count. Dedup of duplicate-logged nights can leave stored
      // a little UNDER expected even when fully captured; a small tolerance avoids refetching
      // those forever, while a real gap (like 28 vs 34) stays unlocked.
      captured = expected === 0 ? capturedThisRun.has(encId) : stored >= expected - 2;
    }

    await prisma.bossProgress.upsert({
      where: {
        guildId_tierId_encounterId: { guildId: guildDbId, tierId: tierDbId, encounterId: encId },
      },
      create: { guildId: guildDbId, tierId: tierDbId, encounterId: encId, killed, deathsCaptured: captured, expectedPulls: expected },
      update: { killed, deathsCaptured: captured, expectedPulls: expected },
    });
  }

  // Store guild rank when this is the newest tracked tier (ranks are "newest tier" per spec).
  const newestZone = Math.max(...env.TRACKED_ZONE_IDS);
  const rankData: {
    lastFetchedAt: Date;
    worldRank?: number | null;
    regionRank?: number | null;
    serverRank?: number | null;
    rankTierId?: number;
  } = { lastFetchedAt: new Date() };
  if (wclZoneId === newestZone) {
    try {
      const gr = await wclRequest<GuildZoneRankingResponse>(GUILD_ZONE_RANKING, {
        id: wclGuildId,
        zoneId: wclZoneId,
      });
      const p = gr.guildData.guild?.zoneRanking?.progress;
      rankData.worldRank = p?.worldRank?.number ?? null;
      rankData.regionRank = p?.regionRank?.number ?? null;
      rankData.serverRank = p?.serverRank?.number ?? null;
      rankData.rankTierId = tierDbId;
    } catch {
      // rank fetch failing shouldn't fail the ingest
    }
  }

  summary.players = playerCache.size;
  await prisma.guild.update({ where: { id: guildDbId }, data: rankData });
  logRateLimit(`deaths guild=${wclGuildId} zone=${wclZoneId}`, await getRateLimitData());
  return summary;
}

// Write presence + deaths for one pull. Presence comes from playerDetails (has server); we
// fall back to composition for anyone missing there.
async function writePullChildren(
  pullId: number,
  data: ReportTableResponse["reportData"]["report"]["table"]["data"],
  details: Map<string, { d: PlayerDetail; role: string }>,
  playerCache: Map<string, number>,
  memberIds: Set<number>,
  summary: DeathIngestSummary,
): Promise<void> {
  // presence: prefer playerDetails (has server + role), else composition (no server/role)
  const present = details.size
    ? [...details.values()].map((v) => ({
        name: v.d.name, server: v.d.server, region: v.d.region, type: v.d.type, role: v.role,
      }))
    : (data.composition ?? []).map((a) => ({
        name: a.name, server: a.server ?? null, region: null as string | null, type: a.type, role: null as string | null,
      }));
  for (const a of present) {
    const pid = await upsertPlayer(playerCache, a.name, a.server ?? null, a.region ?? null, a.type, a.role);
    memberIds.add(pid);
    await prisma.pullPresence.create({ data: { pullId, playerId: pid } });
  }

  const deaths = [...(data.deathEvents ?? [])].sort((a, b) => a.deathTime - b.deathTime);
  let order = 0;
  for (const d of deaths) {
    const det = details.get(d.name);
    const pid = await upsertPlayer(
      playerCache, d.name, det?.d.server ?? null, det?.d.region ?? null, d.type, det?.role ?? null,
    );
    memberIds.add(pid);
    await prisma.pullDeath.create({
      data: { pullId, playerId: pid, deathTime: BigInt(d.deathTime), deathOrder: order },
    });
    summary.deaths += 1;
    order += 1;
  }
}

// ---------------------------------------------------------------------------
// PHASE 2: parses (cheap, independent)
// ---------------------------------------------------------------------------

export async function ingestParses(
  wclGuildId: number,
  wclZoneId: number,
): Promise<ParseIngestSummary> {
  const difficulty = env.DEATH_DIFFICULTY;
  const { guildRow, tierRow, region } = await resolveGuildAndTier(wclGuildId, wclZoneId);
  const guildDbId = guildRow.id;
  const tierDbId = tierRow.id;
  const regionSlug = region.toLowerCase();

  const summary: ParseIngestSummary = {
    guildId: guildDbId,
    tierId: tierDbId,
    playersChecked: 0,
    playersWithParses: 0,
    parses: 0,
  };

  // Every player known for this guild+tier (populated by the death phase).
  const memberships = await prisma.membership.findMany({
    where: { guildId: guildDbId, tierId: tierDbId },
    include: { player: true },
  });

  for (const m of memberships) {
    summary.playersChecked += 1;
    const { player } = m;
    // Use the player's OWN server (captured from playerDetails during death ingest).
    if (!player.server) continue; // no reliable server -> skip; can't do a rankings lookup
    // Healers ranked by hps, everyone else by dps (WCL's default was inconsistent).
    const metric = player.role === "healer" ? "hps" : "dps";
    try {
      const zr = await wclRequest<CharacterZoneRankingsResponse>(CHARACTER_ZONE_RANKINGS, {
        name: player.name,
        server: player.server,
        region: player.region?.toLowerCase() ?? regionSlug,
        zoneId: wclZoneId,
        difficulty,
        metric,
      });
      const cz = zr.characterData.character?.zoneRankings;
      if (!cz) continue;

      await prisma.membership.update({
        where: { id: m.id },
        data: { bestAvg: cz.bestPerformanceAverage },
      });

      let wrote = 0;
      for (const rk of cz.rankings ?? []) {
        await prisma.parse.upsert({
          where: {
            playerId_tierId_encounterId: {
              playerId: player.id,
              tierId: tierDbId,
              encounterId: rk.encounter.id,
            },
          },
          create: {
            playerId: player.id,
            guildId: guildDbId,
            tierId: tierDbId,
            encounterId: rk.encounter.id,
            encounterName: rk.encounter.name,
            difficulty,
            metric,
            specName: rk.bestSpec,
            bestPercent: rk.rankPercent,
            totalKills: rk.totalKills ?? 0,
          },
          update: {
            metric,
            specName: rk.bestSpec,
            bestPercent: rk.rankPercent,
            totalKills: rk.totalKills ?? 0,
            encounterName: rk.encounter.name,
          },
        });
        wrote += 1;
        summary.parses += 1;
      }
      if (wrote > 0) summary.playersWithParses += 1;
    } catch {
      // one character's rankings failing shouldn't abort the tier.
    }
  }

  logRateLimit(`parses guild=${wclGuildId} zone=${wclZoneId}`, await getRateLimitData());
  return summary;
}
