# Death Metric — Specification & Algorithm

> Companion to `start.md`. Defines exactly how "death" performance is computed. This
> supersedes the naive `deaths ÷ fights` note in the v2 spec (§7). Derived from a working
> prototype in `E:\Users\lasse\DiscordBotWow\src\commands\getDeaths.ts`, with the metric,
> mass-death rule, and storage model corrected per decisions recorded below.

## 0. Core design decision — store raw, compute on read

We do **NOT** store a precomputed death ratio. We store the **raw, filtered-down facts** of
each progress pull — who was present and who died, in order — and compute all death metrics
**at read time** using the *current* settings. This means changing a threshold (e.g. "cut off
after 2 deaths" → "after 3") instantly re-scores every player with **no WCL refetch**.

Consequence: the v2 `DeathStat` model (a stored `deathRatio`) is replaced by raw-pull tables
(§4 below). Aggregation happens in the read API / a materialized view, not at ingestion.

## 1. Definitions

- **Progress pull:** a pull (fight) on a boss that occurred **before** that guild's first kill
  of that boss in that tier. If the boss was never killed, *all* pulls on it are progress.
- **Tier / zone:** a WCL `zoneID` (see `start.md` §8). All death data is scoped to a tier.
- **Difficulty:** Mythic by default (`difficulty: 5`). Configurable; the prototype hardcodes 5.
- **Present:** a player appears in the pull's `composition` (they were in the raid for it).
- **Died-first / death order:** deaths within a pull are ordered by `deathTime` ascending.

## 2. The algorithm (ingestion side — what we FETCH and STORE)

Per tracked guild, per tier:

1. **First-kill timestamps.** Query `progressRaceData.progressRace(guildID)` → for each
   encounter, `killedAtTimestamp`. Build `firstKill[encounterId]`. `null` ⇒ never killed.
   - ⚠️ Prototype reads `progressRace[0]` — verify this indexes the correct tier/guild;
     `progressRace` may need a tier argument or return multiple entries. Validate in M2.

2. **List reports.** Query `reportData.reports(guildID, zoneID)` → report `code`s that contain
   fights at the chosen difficulty. Keep reports with ≥1 matching fight.

3. **Select progress fights per report.** For each report, query its `startTime` and
   `fights(difficulty)`. A fight is a **progress pull** if
   `firstKill[encounterID] === null` **OR** `firstKill[encounterID] >= report.startTime`
   (the report began before the boss was first killed).
   - Note: this is report-granularity, matching the prototype. A report that spans the kill
     moment will include some post-kill pulls; acceptable for now, flag as a known limitation.

4. **Fetch per-fight death data.** For each progress fight, query
   `report(code).table(fightIDs: <id>)` → `data.composition` (present players) and
   `data.deathEvents` (`{ name, deathTime }`, plus `id`/`guid` if available — prefer a stable
   player id over name; see §5).

5. **Store raw pull facts** (NOT aggregated). For each progress pull, persist:
   - the pull identity (guild, tier, encounter, difficulty, report code, fight id, startTime),
   - the **composition** (list of present players),
   - the **ordered death events** (player + deathTime), UNFILTERED — store every death.

   > We store deaths **unfiltered** so the mass-death rule and the cut-off-after-N rule can be
   > re-applied at read time with changed settings. Filtering at ingestion would bake the
   > thresholds into the data and defeat the whole point of decision §0.

## 3. The metric (read side — what we COMPUTE from stored facts)

Given the raw pulls for a (tier[, encounter]) and the current settings:

**Settings (all configurable — §6):**
- `cutoffAfterDeaths` (N, default **2**): per pull, only the first N deaths count.
- `massDeathCount` (M, default **5**): mass-death threshold.
- `massDeathWindowMs` (W, default **3000**): the time window for the mass-death rule.
- `difficulty` (default Mythic / 5).

**Per progress pull, in order:**

1. **Mass-death exclusion (whole-pull).** Sort deaths by `deathTime`. If **M or more** deaths
   fall within **any W-ms window starting at the first death** (i.e. the first death and all
   deaths with `deathTime <= firstDeathTime + W` number ≥ M), **discard the entire pull** —
   no player gets a death or a "present" credit adjustment for scoring? See note. The pull is
   treated as a raid-wide wipe, not individual fault.
   - Correct window semantics: measure from the **first** death forward W ms (a clean
     lower-bounded window), fixing the prototype's unbounded `<= current + W` comparison.
   - **Presence for excluded pulls:** an excluded pull still counts as a pull the player was
     *present* for? → **No.** Exclude it from BOTH numerator and denominator for that pull, so
     a wipe-mechanic pull neither helps nor hurts anyone. (This matches "do not count any
     deaths from that fight" and keeps the ratio meaningful.)

2. **Cut off after N deaths.** For a non-excluded pull, take only the **first N** deaths by
   `deathTime`. Each counted death is attributed to the player who died.
   - **Metric decision:** first N deaths each count (N default 2), NOT only the single first
     death. (Prototype behavior, confirmed.)

3. **Tally.** For each player:
   - `pullsPresent` += 1 for every non-excluded progress pull where they were in composition.
   - `countedDeaths` += number of the pull's first-N deaths attributed to them.
   - (Optional, store-both-friendly) `diedFirstCount` += 1 if they were the pull's first death.

**Player score for the scope:**
`deathRate = countedDeaths / pullsPresent` (guard divide-by-zero → 0 or null when
`pullsPresent === 0`). Present as a percentage.

**Scopes computed:**
- **Boss-specific:** restrict pulls to one `encounterID`.
- **Tier overall:** all encounters in the tier combined (sum counted deaths, sum pulls
  present across bosses).

## 4. Data model changes vs. `start.md`

Replace the single `DeathStat` model with raw-pull storage. Aggregates are derived, not stored
(optionally materialized for leaderboard speed — see §7).

```prisma
// One row per progress pull we ingested (raw fact).
model ProgressPull {
  id          Int      @id @default(autoincrement())
  guildId     Int
  guild       Guild    @relation(fields: [guildId], references: [id])
  tierId      Int
  tier        Tier     @relation(fields: [tierId], references: [id])
  encounterId Int
  encounterName String
  difficulty  Int                                   // 5 = Mythic
  reportCode  String
  fightId     Int
  startTime   BigInt                                // report/fight start (ms epoch)
  deaths      PullDeath[]
  presences   PullPresence[]

  @@unique([reportCode, fightId])
  @@index([guildId, tierId, encounterId])
}

// Who was present in a given pull (composition).
model PullPresence {
  id       Int          @id @default(autoincrement())
  pullId   Int
  pull     ProgressPull @relation(fields: [pullId], references: [id], onDelete: Cascade)
  playerId Int
  player   Player       @relation(fields: [playerId], references: [id])

  @@unique([pullId, playerId])
  @@index([playerId])
}

// Every death in a pull, UNFILTERED, ordered by deathTime. Filtering happens on read.
model PullDeath {
  id        Int          @id @default(autoincrement())
  pullId    Int
  pull      ProgressPull @relation(fields: [pullId], references: [id], onDelete: Cascade)
  playerId  Int
  player    Player       @relation(fields: [playerId], references: [id])
  deathTime BigInt                                  // ms from fight start (or epoch — be consistent)
  deathOrder Int                                    // 0-based index within the pull

  @@index([pullId, deathOrder])
  @@index([playerId])
}
```

`Player` gains `pullPresences PullPresence[]` and `pullDeaths PullDeath[]` relations.
The v2 `DeathStat` model is removed. `Parse` is unchanged.

## 5. Player identity (important)

The prototype keys players by **name** (`death.name`, `composition[].name`). Names collide
across realms and change on transfer/rename. **Prefer a stable id.** The `table` and
`deathEvents` payloads usually include an actor `id`/`guid` — capture it and resolve to our
`Player.wclId`. If only names are available in `table`, document the limitation and dedupe by
`name` within a guild+tier as a fallback (matches prototype), leaving a TODO to upgrade to
canonical ids. This ties directly into the `Player` identity question already flagged in
`start.md` M2/M3.

## 6. Settings (changeable) — where they live

Per decision, metrics are computed on read, so settings are **read-time parameters**, not
baked into stored data. Provide:

- **Env defaults:** `DEATH_CUTOFF_AFTER` (2), `DEATH_MASS_COUNT` (5), `DEATH_MASS_WINDOW_MS`
  (3000), `DEATH_DIFFICULTY` (5). Validated with zod at startup.
- **A settings record** (single-row `Settings` table, or reuse config) holding the current
  defaults, editable via a future settings UI/endpoint.
- **Per-request overrides:** read endpoints accept optional query params
  (`?cutoff=&massCount=&massWindow=`) so the UI can preview different thresholds live without
  persisting them. Fall back to the settings record, then env defaults.

## 7. Leaderboard integration (ties to `start.md` §11)

The death leaderboard ("worst / most-dying players") ranks by the **computed** metric, not a
stored column. Because computing over all pulls on every request is expensive:

- Compute per (player, tier[, encounter]) on read for detail pages (cheap — one player).
- For **global leaderboards**, either (a) compute with the current default settings and cache
  the result (invalidate when settings change or ingestion runs), or (b) maintain a
  materialized aggregate refreshed after ingestion and after a settings change. Start with
  (a); note (b) as the scale path.
- Leaderboard entries still carry **guild attribution** (which guild the player was in for
  those pulls) per the v2 requirement — take it from `ProgressPull.guildId`.

## 8. Validation findings (RESOLVED against live API in M3, guild 572215)

All M2–M4 TODOs were validated against real payloads (zones 44 "Manaforge Omega" and 46):

1. ✅ **`progressRace` is `array[1]`** for a single guild — `progressRace[0]` is correct. Each
   `encounters[]` entry has `id`, `name`, `isKilled`, **`killedAtTimestamp`** (epoch ms, or the
   boss is not killed), and `pullCount`. Use `killedAtTimestamp` for the progress cutoff.
2. ✅ **Progress detection is FIGHT-level and tier-scoped.** `progressRace` MUST be called with
   `zoneID` + `difficulty` (without them it returns the guild's *current* tier, not the one
   being ingested — this was a real bug). A fight is progress when its ABSOLUTE start
   (`report.startTime + fight.startTime`) is `<= killedAtTimestamp` (before AND including the
   kill pull), or the boss was never killed. Verified: stored pull counts match WCL's own
   per-boss `pullCount` almost exactly.
3. ✅ **`deathTime` is FIGHT-RELATIVE milliseconds** (e.g. 3411, 9446, 13439 = ms since pull
   start), NOT epoch. The mass-death window math (`deathTime <= firstDeathTime + W`) works
   directly on these values. Store as-is.
4. **Player identity — keyed by character NAME only (project decision).** `Player` is unique on
   `name`. `server`/`region` are stored (informational) but NOT part of identity.
   - **Server source:** `table.playerDetails.{dps,tanks,healers}[]` carries per-player `server`
     + `region` (composition/deathEvents do NOT). The death phase captures it there and stores
     it on the `Player`, so the parse phase can look each character up on its OWN realm.
   - **Trade-off (accepted):** a rename, or two different-realm characters sharing a name, can
     merge/split incorrectly. Fine for a guild-scoped dashboard. `Player.wclId` is optional.
5. ✅ **Rate-limit cost confirmed:** `report.table(fightIDs)` ≈ **~10 points per call**, by far
   the most expensive step (one call per progress fight). `report.rankings` and `reports`/
   `progressRace` are cheap (~1–3 pts). Batch fights per `table` call where possible and let the
   backfill worker's rate-limit floor (`start.md` §9) throttle it. Log point spend each fetch.

### Parse data source (FINAL — changed during M3)
Parses come from **`characterData.character.zoneRankings(zoneID, difficulty)`**, one call per
character, NOT from `report.rankings` (which only returns a top-N slice per fight). zoneRankings
gives, for the whole tier: `bestPerformanceAverage` (tier-level), and per-boss `rankings[]` with
`encounter{id,name}`, `rankPercent` (best %), `bestSpec`, `totalKills`. We store only **best %
per boss** (`Parse.bestPercent`) and the **tier best-average** (`Membership.bestAvg`) — median
and raw-amount were intentionally dropped as unneeded.

### Two-phase, decoupled ingestion (FINAL architecture)
Ingestion is split into two INDEPENDENT, idempotent functions so either can run/re-run without
redoing the other's work:
- **`ingestDeaths(guild, tier)`** — expensive (~10 pts per progress fight via `table`). Stores
  raw pulls + presence + unfiltered deaths; captures each player's real server.
- **`ingestParses(guild, tier)`** — cheap (~1 pt per player). Reads the roster (memberships)
  and fetches each player's `zoneRankings` on their own realm.

### Duplicate-log dedup (FINAL)
Two uploaders logging the same night produce duplicate pulls. Dedup key: same `encounterId` +
absolute start within **30s**; on a match keep the recording with more deaths+presences. Caught
269 duplicates in one real tier — a third of raw pulls.

### Encounter whitelist (FINAL)
`reports(zoneID)` can return non-raid fights (Mythic+ dungeon bosses). Ingestion filters fights
to the tier's real boss encounters (synced into the `Encounter` table), dropping the leak.

### Schema (as built in M3)
`Player`: unique on `name`; `server`/`region` optional. `Parse`: `[playerId,tierId,encounterId]`
unique, holds `bestPercent` + `specName` + `totalKills`. `Membership`: holds `bestAvg`.
`ProgressPull`: `startTime` = absolute epoch, `deathCount`/`presenceCount` cached for dedup.
```