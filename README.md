# Warcraft Logs Guild Dashboard

A web app that displays World of Warcraft guild/player performance data (parse percentiles and
a progress-pull death metric) pulled from the Warcraft Logs (WCL) v2 API. Data is fetched on a
schedule into our own Postgres database; the app reads only from that database.

See [`start.md`](./start.md) for the full build spec and [`death-metric.md`](./death-metric.md)
for the death-metric algorithm.

## Tech stack

- TypeScript everywhere, npm workspaces monorepo
- Backend: Node + Fastify (JSON API + scheduled fetch + backfill worker)
- Frontend: Vite + React SPA (calls our backend only)
- Database: PostgreSQL via Prisma
- Local dev DB: PostgreSQL via Docker Compose

## Prerequisites

- Node.js ≥ 20
- Docker Desktop (for local Postgres)

## 1. Create WCL API credentials

1. Log in at <https://www.warcraftlogs.com>.
2. Go to your client-management page: <https://www.warcraftlogs.com/api/clients/>.
3. Create a client (any name; the redirect URL is unused for client-credentials). You'll get a
   **Client ID** and **Client Secret**.
4. These are server-side only — they must never reach the browser.

## 2. Configure environment

```bash
cp .env.example .env
```

Fill in `WCL_CLIENT_ID` and `WCL_CLIENT_SECRET` in `.env`. The other values have sane defaults
(see comments in `.env.example`). `.env` is gitignored — never commit real secrets.

## 3. Start Postgres

```bash
npm run db:up      # docker compose up -d  (Postgres on localhost:5432)
```

## 4. Install dependencies

```bash
npm install        # installs all workspaces
npm run shared:build   # build @wcl/shared once (backend/frontend import its types)
```

## 5. Run database migrations

```bash
npm run backend:migrate    # prisma migrate dev — creates tables
```

## 6. Start the apps

In two terminals (or use `npm run dev` to run both):

```bash
npm run backend:dev    # Fastify on http://localhost:3001
npm run frontend:dev   # Vite on http://localhost:5173  (proxies /api → backend)
```

Verify:

- <http://localhost:3001/api/health> → `{"status":"ok","time":"…"}`
- <http://localhost:5173> → placeholder page showing "backend ok @ …"

## Milestones

Built in order (see `start.md` §12): **M1 scaffold** ✅ · M2 WCL auth + tiers · M3 ingestion ·
M4 add-guild + backfill · M5 scheduler · M6 read API · M7 frontend · M8 deployment config.

## Adding a guild (M4+, not yet available)

Once M4 lands: `POST /api/guilds` with a WCL guild id inserts a pending guild and enqueues a
historical backfill of the recent tiers. It does **not** fetch live on the request path.
