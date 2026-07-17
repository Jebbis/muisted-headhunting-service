# Warcraft Logs Guild Dashboard — Build Specification

> Instruction document for Claude Code. Build the project described below. Follow the
> milestones in order and stop after each one so I can verify before you continue.
>
> Companion document: `death-metric.md` defines the death metric in full.

## 1. Goal

A web app that displays performance data for World of Warcraft players and guilds, pulled
from the Warcraft Logs (WCL) v2 API. Users can add guilds to track by ID. For each tracked
guild the app shows which players raided in a given tier and their stats; each player has a
detail page with their historical data across raid tiers; and global leaderboards rank the
best players by parse and by deaths.

Data is **not** fetched live on every page load. A scheduled job fetches from the WCL API on
an interval (default: once per day) and stores results in our own database. A separate
background worker performs one-time historical backfills when a new guild is added. The web
app reads only from our database. This keeps page loads instant and stays within the WCL API
rate limit.

## 2. Tech stack (fixed — do not substitute)

- **Language:** TypeScript everywhere.
- **Backend:** Node + Fastify. Serves a JSON API, runs the scheduled fetch job, and runs the
  backfill worker.
- **Frontend:** Vite + React (SPA), with client-side routing (React Router). Calls our own
  backend only — never calls WCL directly.
- **Database:** PostgreSQL, accessed via Prisma.
- **Scheduler:** node-cron, running inside the backend process.
- **GraphQL client:** graphql-request (for talking to WCL).
- **Structure:** monorepo (npm/pnpm workspaces) with a shared package for types.
- **Local dev DB:** PostgreSQL via Docker Compose.

Do not introduce Next.js, serverless functions, Apollo Client, or any ORM other than Prisma.

## 3. Critical external constraints (these shape the design)

The WCL v2 API is **GraphQL** and requires server-side authentication. Details:

- **Public API endpoint:** `https://www.warcraftlogs.com/api/v2/client`
- **Token endpoint:** `https://www.warcraftlogs.com/oauth/token`
- **Auth flow:** OAuth2 **client credentials**. POST to the token endpoint with HTTP Basic
  auth (`client_id` as username, `client_secret` as password) and body
  `grant_type=client_credentials`. You get back a bearer access token. Send it as
  `Authorization: Bearer <token>` on GraphQL requests.
- **The client secret must never reach the browser.** All WCL calls happen in the backend.
- **Rate limit:** ~3,600 points per hour. Points are consumed by how much _nested_ data a
  query requests, not per request. The API exposes `rateLimitData { limitPerHour,
  pointsSpentThisHour, pointsResetIn }` — query it and log remaining budget after each fetch.

Implications you must honor:

- Fetch guilds **sequentially** (or in small batches) during ingestion, not all at once.
- Request only the nested fields actually needed.
- Cache the access token in memory and reuse it until it expires; don't request a new token
  per call.
- **Backfill is rate-limit-heavy.** The backfill worker MUST check `rateLimitData` and pause
  when remaining budget is low (see §9). This is enforced, not just logged.

## 4. Architecture — three independent loops

Keep these three concerns strictly separated.

**Ingestion loop (daily write path):**
`node-cron trigger → authenticate to WCL → for each ACTIVE guild: run GraphQL query for the
current tier → transform response → upsert into Postgres → log rate-limit budget`

**Backfill loop (on-demand write path):**
`new guild added → guild row inserted as "pending" → backfill jobs enqueued (one per recent
tier) → worker drains queue sequentially, rate-limit-aware → upsert into Postgres → mark
guild "active" when done`

**Serving loop (read path):**
`React SPA → GET our backend's JSON API → backend reads Postgres only → returns JSON`

The serving loop must NEVER call WCL. Adding a guild (`POST /api/guilds`) does NOT fetch
live; it only inserts a pending row and enqueues backfill jobs that the worker picks up.
If a guild has no cached data yet, the API returns an empty/"pending" state — it does not
trigger a live fetch on the request path.

## 5. Access model (auth deferred, but design for it)

There is **no authentication in this version.** Write endpoints (`POST /api/guilds`) are open.
However, they MUST be structured so a single auth middleware can be dropped in front of the
write routes later without touching the route handlers. Concretely:

- Group all mutating routes under a plugin/prefix that a future `requireAuth` hook can guard.
- Do not scatter write logic into otherwise-public handlers.

Leave a clear `// TODO(auth):` comment at the guard point. Do not build auth now.

## 6. Repository layout

```
warcraftlogs-dashboard/
├── package.json                 # workspace root
├── docker-compose.yml           # local Postgres
├── .env.example
├── packages/
│   └── shared/                  # shared TypeScript types (Guild, Player, Parse, Tier, etc.)
│       ├── package.json
│       └── src/index.ts
├── apps/
│   ├── backend/
│   │   ├── package.json
│   │   ├── prisma/
│   │   │   └── schema.prisma
│   │   └── src/
│   │       ├── index.ts             # Fastify bootstrap + start cron + start backfill worker
│   │       ├── env.ts               # validated env vars (zod)
│   │       ├── db.ts                # Prisma client singleton
│   │       ├── wcl/
│   │       │   ├── auth.ts          # token fetch + in-memory cache
│   │       │   ├── client.ts        # graphql-request client
│   │       │   ├── queries.ts       # GraphQL query strings
│   │       │   ├── tiers.ts         # fetch/sync the zone (tier) catalog
│   │       │   └── ingest.ts        # fetch one guild+tier → transform → upsert
│   │       ├── jobs/
│   │       │   ├── scheduler.ts     # node-cron wiring (daily incremental)
│   │       │   └── backfill.ts      # backfill queue worker (recent N tiers)
│   │       └── routes/
│   │           ├── guilds.ts        # GET /api/guilds, GET /api/guilds/:id, POST /api/guilds
│   │           ├── players.ts       # GET /api/players/:id
│   │           ├── leaderboards.ts  # GET /api/leaderboards
│   │           ├── tiers.ts         # GET /api/tiers
│   │           └── health.ts        # GET /api/health
│   └── frontend/
│       ├── package.json
│       ├── vite.config.ts
│       └── src/
│           ├── main.tsx
│           ├── api.ts               # typed fetch wrappers to backend
│           ├── pages/
│           │   ├── GuildList.tsx
│           │   ├── GuildDetail.tsx      # tier switcher; lists players in that tier
│           │   ├── PlayerDetail.tsx     # player history grouped by tier
│           │   └── Leaderboards.tsx     # top parses + top deaths, global
│           └── components/
│               ├── AddGuildForm.tsx
│               ├── TierSwitcher.tsx
│               ├── ParseTable.tsx
│               ├── DeathStats.tsx
│               └── LeaderboardTable.tsx
```

## 7. Data model (Prisma — starting point, refine against real API responses)

The key change from v1: **the Player owns performance data** (parses, deaths). Every stat is
stamped with the **tier** it was earned in and the **guild** it was earned with. A `Membership`
row records that a player raided in a guild during a tier, which drives the guild view's
"who raided in this tier" and the tier switcher.

```prisma
model Guild {
  id             Int          @id @default(autoincrement())
  wclId          Int          @unique          // WCL internal guild id (required; users add by id)
  name           String
  serverSlug     String
  region         String                          // "US", "EU", etc.
  faction        String?
  trackingStatus String       @default("pending") // "pending" | "active" | "error"
  lastFetchedAt  DateTime?
  createdAt      DateTime     @default(now())
  memberships    Membership[]
  parses         Parse[]
  progressPulls  ProgressPull[]                    // death data: see death-metric.md §4
  backfillJobs   BackfillJob[]
}

model Player {
  id            Int            @id @default(autoincrement())
  wclId         Int            @unique            // WCL character/canonicalID; guild-independent
  name          String
  classSlug     String?
  memberships   Membership[]
  parses        Parse[]
  pullPresences PullPresence[]                    // death data: see death-metric.md §4
  pullDeaths    PullDeath[]
  updatedAt     DateTime       @updatedAt
}

model Tier {
  id        Int      @id @default(autoincrement())
  wclZoneId Int      @unique                     // WCL zone id
  name      String                               // e.g. "Nerub-ar Palace"
  expansion String?
  sortOrder Int                                  // for ordering tiers newest→oldest
  parses    Parse[]
  progressPulls ProgressPull[]                   // death data: see death-metric.md §4
  memberships Membership[]
}

// "player raided in this guild during this tier" — drives guild view + tier switcher
model Membership {
  id        Int     @id @default(autoincrement())
  playerId  Int
  player    Player  @relation(fields: [playerId], references: [id])
  guildId   Int
  guild     Guild   @relation(fields: [guildId], references: [id])
  tierId    Int
  tier      Tier    @relation(fields: [tierId], references: [id])

  @@unique([playerId, guildId, tierId])
  @@index([guildId, tierId])
}

model Parse {
  id             Int      @id @default(autoincrement())
  playerId       Int
  player         Player   @relation(fields: [playerId], references: [id])
  guildId        Int                              // guild the parse was EARNED with
  guild          Guild    @relation(fields: [guildId], references: [id])
  tierId         Int
  tier           Tier     @relation(fields: [tierId], references: [id])
  encounterId    Int
  encounterName  String
  difficulty     String                           // e.g. "Mythic", "Heroic"
  specName       String?
  metric         String                           // "dps" | "hps"
  percentile     Float?                           // parse % (0-100)
  rankPercentile Float?
  amount         Float?                           // raw dps/hps
  updatedAt      DateTime @updatedAt

  @@unique([playerId, tierId, encounterId, difficulty, specName, metric])
  @@index([tierId, metric, percentile])           // leaderboard: best parses per tier
}

// DEATH DATA: see death-metric.md. We do NOT store a precomputed deathRatio.
// Instead we store raw progress-pull facts (ProgressPull / PullPresence / PullDeath) and
// compute the death metric on read with the current, changeable settings. The models below
// are defined in death-metric.md §4 and replace the old single DeathStat model:
//   ProgressPull  — one row per ingested progress pull (guild, tier, encounter, report, fight)
//   PullPresence  — who was in the raid for that pull (composition)
//   PullDeath     — every death in the pull, unfiltered, ordered (filtering is read-time)
// Player therefore gains pullPresences[] and pullDeaths[] relations instead of deathStats[].

// DB-backed backfill queue — survives restarts, visible progress, throttleable
model BackfillJob {
  id        Int      @id @default(autoincrement())
  guildId   Int
  guild     Guild    @relation(fields: [guildId], references: [id])
  tierId    Int
  status    String   @default("queued")           // "queued" | "running" | "done" | "error"
  attempts  Int      @default(0)
  lastError String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([guildId, tierId])
  @@index([status])
}
```

Note on **death data**: the death metric is NOT a simple deaths ÷ fights ratio. It is computed
from **progress pulls** (pulls before a guild's first kill of a boss), with a configurable
"cut off after N deaths per pull" rule and a "mass-death excludes the whole pull" rule, and is
available both boss-specific and tier-overall. It is stored raw and computed on read so
settings can change without refetching. **See `death-metric.md` for the full algorithm, the
`ProgressPull`/`PullPresence`/`PullDeath` models, and settings.**

Note on **leaderboards** (ranking basis, confirmed): rank by each player's **best single
result** in the tier — top parse percentile for the parse chart, highest deaths (or death
ratio) for the death chart — and show the guild attached to that specific record. Because
`Parse`/`DeathStat` already carry `guildId`, "which guild they earned it with" is a column
read, not a join guess.

## 8. Tiers (the raid-tier catalog)

Tiers correspond to WCL **zones**. Do not hardcode them. Implement `wcl/tiers.ts` to fetch
`worldData { zones { id name ... } }` and upsert into the `Tier` table with a sensible
`sortOrder` (newest first). Run this sync at startup and before a backfill so tier ids/names
are always current. `BACKFILL_TIERS` (env) controls how many recent tiers a new guild
backfills (default 3: current + 2 previous).

## 9. Adding guilds + backfill behavior

- `POST /api/guilds` accepts a **WCL guild id** (plus region/server if the API needs them to
  resolve). It inserts a `Guild` row with `trackingStatus = "pending"` and enqueues one
  `BackfillJob` per recent tier (up to `BACKFILL_TIERS`). It returns immediately — no WCL call
  on the request path.
- The **backfill worker** (`jobs/backfill.ts`) runs inside the backend process, draining
  `BackfillJob` rows sequentially:
  - Before each job, query `rateLimitData`. If remaining budget is below a configurable
    threshold (`RATE_LIMIT_FLOOR`, default e.g. 300 points), **pause** until the budget resets
    (`pointsResetIn`), then continue. Log every pause.
  - On success mark the job `done`; when a guild's jobs are all done, set the guild
    `trackingStatus = "active"`.
  - On transient failure, retry with backoff (bump `attempts`); after a max, mark job `error`
    and continue — never crash the worker.
- Daily cron (`jobs/scheduler.ts`) processes only `active` guilds for the **current tier**,
  sequentially, logging rate-limit budget between guilds.

## 10. Environment variables

Create `.env.example` with:

```
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/wcl?schema=public"
WCL_CLIENT_ID=""
WCL_CLIENT_SECRET=""
FETCH_CRON="0 6 * * *"        # daily at 06:00; make configurable
BACKFILL_TIERS="3"            # recent tiers to backfill on new-guild add
RATE_LIMIT_FLOOR="300"        # pause backfill when remaining points fall below this
DEATH_CUTOFF_AFTER="2"        # death metric: count only first N deaths per pull (death-metric.md)
DEATH_MASS_COUNT="5"          # death metric: N+ deaths in the window excludes the whole pull
DEATH_MASS_WINDOW_MS="3000"   # death metric: mass-death time window (ms)
DEATH_DIFFICULTY="5"          # 5 = Mythic
PORT="3001"
```

`WCL_CLIENT_ID` / `WCL_CLIENT_SECRET` are obtained by logging into Warcraft Logs and creating
a client at their client-management page (manual step, documented in the README).

## 11. Backend read API (shapes)

- `GET /api/health` — liveness.
- `GET /api/tiers` — the tier catalog (for the tier switcher), newest first.
- `GET /api/guilds` — list of tracked guilds with `trackingStatus`.
- `GET /api/guilds/:id?tier=<tierId>` — guild info + the players who have a `Membership` in
  that tier, each with their parses/death stats for that tier. Defaults to the newest tier the
  guild has data for if `tier` is omitted.
- `GET /api/players/:id` — player info + parses grouped by tier, plus their **computed death
  metric** per tier and per boss (see death-metric.md §3), each record showing the guild it
  was earned with. Accepts optional death-setting overrides `?cutoff=&massCount=&massWindow=`.
- `GET /api/leaderboards?tier=<tierId>&metric=parses|deaths&limit=<n>` — global top players
  for that tier: best single parse, or the death metric (computed per death-metric.md), per
  player, each with guild attribution. Death leaderboard also accepts the override params.
  Parses = pure DB aggregation; deaths = computed/cached (death-metric.md §7). No WCL call.
- `GET /api/guilds/:id?tier=<tierId>&encounter=<encounterId>` — the guild view may also scope
  the death metric to a single boss via `encounter` (boss-specific vs. tier-overall).

All response shapes come from `packages/shared`.

## 12. Milestones (build in this order; pause after each)

**M1 — Scaffold.** Monorepo, workspaces, Docker Compose Postgres, Prisma initialized with the
v2 schema above, `.env.example`, backend boots on Fastify with `GET /api/health`, frontend
boots with a placeholder page + React Router. Verify: `docker compose up`, migrations run,
both apps start.

**M2 — WCL auth + tier catalog + one query.** Implement `wcl/auth.ts` (token + in-memory
cache), `wcl/tiers.ts` (sync zones→Tier), and a standalone script that runs one GraphQL query
(fetch a guild by id) and prints the JSON plus current `rateLimitData`. Verify: real data +
tier catalog populate with valid creds.

**M3 — Tier-aware, player-centric ingestion.** `wcl/ingest.ts` fetches a guild + members +
their parses **for one tier**, plus the **progress-pull death data** per death-metric.md §2
(first-kill timestamps → progress reports → progress fights → per-fight composition + death
events), and upserts idempotently into Player/Membership/Parse and
ProgressPull/PullPresence/PullDeath (stamped with tier + guild). Deaths are stored **raw and
unfiltered** — no metric computed at ingestion. Run once manually. Verify: players,
memberships, parses, and raw progress pulls (with presences + ordered deaths) appear with
correct tier + guild; validate the death-metric.md §8 TODOs against real payloads.

**M4 — Add-guild endpoint + backfill worker.** `POST /api/guilds` inserts pending guild +
enqueues `BackfillJob`s. `jobs/backfill.ts` drains the queue sequentially, rate-limit-aware
(pauses below `RATE_LIMIT_FLOOR`), marks guild active when done. Verify: adding a guild
backfills its recent N tiers into the DB, respecting the budget.

**M5 — Daily scheduler.** Wire current-tier ingestion into node-cron over active guilds,
sequential, rate-limit logging between guilds. Verify: manual trigger or short interval
refreshes active guilds' current tier.

**M6 — Backend read API.** All endpoints in §11, reading Postgres only. Implement the
**read-time death-metric computation** (death-metric.md §3): mass-death whole-pull exclusion,
cut-off-after-N, boss-specific and tier-overall scopes, with settings from env/settings record
and optional per-request overrides. Verify: JSON matches shared types; tier filtering, player
history, and both parse + death leaderboards return correct data; changing a death setting
(or override param) re-scores without any refetch.

**M7 — Frontend.** GuildList (+ AddGuildForm), GuildDetail (TierSwitcher + ParseTable +
DeathStats, showing players in the selected tier), PlayerDetail (history by tier),
Leaderboards (top parses + top deaths, each with guild attribution). Plain, readable UI.
Verify: end-to-end in the browser against real cached data.

**M8 — Deployment setup (DigitalOcean).** Produce the production deployment files (§14): a
production `docker-compose.prod.yml`, a `Caddyfile`, `.env.prod.example`, and a README deploy
section. Do NOT deploy — just generate config + docs. Verify: files exist and are internally
consistent with the env vars and ports used elsewhere.

## 13. Conventions & guardrails

- Validate env vars at startup with zod; fail fast if WCL creds are missing.
- Share every cross-boundary type from `packages/shared` — no duplicated interfaces.
- All WCL access is backend-only; the frontend never sees the client secret or WCL URLs.
- Use Prisma `upsert` for all ingestion so re-runs are idempotent.
- Wrap WCL calls with basic retry/backoff on transient errors; abort a single guild/tier fetch
  (don't crash the job/worker) if it fails, log it, mark the job/guild `error`, and continue.
- Backfill worker MUST enforce the rate-limit floor (§9), not just log it.
- Keep GraphQL queries requesting the minimum nested fields needed (rate limit).
- Structure write routes so a future auth middleware drops in cleanly (§5); leave the
  `// TODO(auth):` marker.
- Write a README covering: creating WCL API credentials, `.env` setup, `docker compose up`,
  migrations, adding a guild (and what backfill does), and starting both apps.

## 14. Deployment (DigitalOcean — single Droplet)

Unchanged in intent from v1. One Droplet runs everything: the Fastify backend (with its
node-cron ingestion job AND the backfill worker), a self-managed Postgres container, and Caddy
serving the built React frontend while reverse-proxying `/api` to the backend. Generate the
config below; do not provision or deploy anything.

### 14.1 The persistent-volume rule (critical — do not skip)

Postgres data MUST live in a **named Docker volume**, never inside the container's own
filesystem. Without this, every `docker compose down` / rebuild / image upgrade destroys the
database. The data is a refetchable cache — but re-running backfill wastes real rate-limit
budget and time, and the failure is silent until a redeploy. So:

- The `db` service MUST mount a named volume at `/var/lib/postgresql/data`.
- Declare the volume in the top-level `volumes:` block.
- In the README, warn explicitly: never run `docker compose down -v` in production.

### 14.2 `docker-compose.prod.yml` (backend + Postgres + Caddy)

Three services (db / backend / caddy) following the v1 shape: postgres:18 with a named
`pgdata` volume and healthcheck; backend built from `./apps/backend`, `depends_on` db healthy,
env from `.env.prod`, runs `npx prisma migrate deploy` on startup then boots Fastify + cron +
backfill worker, `expose: 3001` (no public port); caddy:2 with public `80`/`443`, mounting the
`Caddyfile`, the built `./apps/frontend/dist`, and `caddy_data`/`caddy_config` volumes.
Postgres is NOT exposed publicly. `DATABASE_URL` points at the `db` service name.

### 14.3 `Caddyfile`

```
your-domain.com {
    handle /api/* {
        reverse_proxy backend:3001
    }
    handle {
        root * /srv/frontend
        try_files {path} /index.html      # SPA fallback for client-side routing
        file_server
    }
}
```

### 14.4 Production env

`.env.prod.example` with: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`
(using the `db` service host), `WCL_CLIENT_ID`, `WCL_CLIENT_SECRET`, `FETCH_CRON`,
`BACKFILL_TIERS`, `RATE_LIMIT_FLOOR`, and the domain used in the Caddyfile. The real
`.env.prod` is created on the Droplet and never committed.

### 14.5 README deploy section

Document the manual deploy steps: create an Ubuntu Droplet; install Docker + compose plugin;
point a DNS A record at the Droplet's IP; clone the repo; create `.env.prod`; build the
frontend so `dist/` exists; run `docker compose -f docker-compose.prod.yml up -d`; confirm
migrations ran and the cron/backfill logged their first activity. Include the `down -v`
warning and a one-line `pg_dump` backup suggestion.

### 14.6 Alternative noted, not built

The DB can later move to a DO Managed Database by changing only `DATABASE_URL` (remove the
`db` service + volume). Keep app and DB in the same region. Do not build this now.

## 15. Out of scope for now

Authentication/login (deferred but designed for — §5), user accounts with per-user tracked
lists, private-report (PKCE) auth, historical trend *charts* (line graphs over time), and
cross-tier aggregate rankings. Everything runs locally first (M1–M7); deployment config (M8)
is generated but deployment is performed manually by me.
