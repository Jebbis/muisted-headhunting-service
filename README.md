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

## Adding a guild

Use the **Add guild** form on the Guilds page (name + realm + region), or `POST /api/guilds`
with `{ "name", "realm", "region" }` (or `{ "wclId" }`). The guild is resolved against WCL and
stored as `pending`; the backfill worker ingests it (it does **not** fetch on the request path).

Backend scripts (run from `apps/backend`, e.g. `npm run seed:guilds -w @wcl/backend`):

- `seed:guilds` — resolve + add the curated guild list
- `backfill` — drain all `pending` guilds now (deaths + parses)
- `refresh` — refresh all `active` guilds now (what the daily scheduler runs)
- `pull:zone -- <zoneId> <wclGuildId>...` — ingest one zone for specific guilds

---

## Production deployment

The app ships as three containers — **Postgres + Fastify backend + Caddy** — via
`docker-compose.prod.yml`. Caddy serves the built React SPA and reverse-proxies `/api` to the
backend, with automatic HTTPS. It runs on any Docker-capable Linux server (a DigitalOcean
Droplet, Hetzner/Linode/Vultr VPS, etc.).

### Files

- `docker-compose.prod.yml` — the three-service stack
- `apps/backend/Dockerfile` — multi-stage backend image (builds shared + backend, runs
  `prisma migrate deploy` on start, then boots the API + scheduler + backfill worker)
- `Caddyfile` — SPA static serving + `/api` reverse proxy (IP-only HTTP by default; optional
  domain + automatic HTTPS)
- `.env.prod.example` — production env template

### Steps

The default config runs on the **Droplet's IP over plain HTTP — no domain required**.
(Upgrading to a domain + HTTPS is one line; see the note after these steps.)

1. **Provision a server** (e.g. an Ubuntu DigitalOcean Droplet) and install Docker + the
   compose plugin.
2. **Clone the repo** onto the server.
3. **Create `.env.prod`**: `cp .env.prod.example .env.prod` and fill in real values
   (Postgres password, `DATABASE_URL` using the `db` host, WCL client id/secret, tracked
   zones). `.env.prod` is git-ignored and lives only on the server.
4. **Build the frontend** so Caddy has static files to serve:
   ```bash
   npm ci && npm run shared:build && npm run build -w @wcl/frontend
   ```
   This produces `apps/frontend/dist`, which the compose file mounts into Caddy.
5. **Launch**:
   ```bash
   docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
   ```
   On first start the backend applies migrations automatically. Check logs to confirm the
   scheduler/backfill logged their first activity:
   ```bash
   docker compose -f docker-compose.prod.yml logs -f backend
   ```
6. Visit **`http://YOUR_DROPLET_IP`**. (Open ports 80/443 in the Droplet firewall if enabled.)

### Optional: add a domain + automatic HTTPS

No domain is needed to run, but a domain gives you a clean URL and free HTTPS:

1. Point an `A` record for your domain at the Droplet's IP.
2. In `Caddyfile`, replace the `:80 {` line with `your-domain.com {`.
3. Re-run the launch command. Caddy issues + renews a Let's Encrypt certificate automatically
   once DNS resolves — visit `https://your-domain.com`.

### ⚠️ Never run `docker compose down -v` in production

The `-v` flag deletes named volumes — including `pgdata`, i.e. the entire database. Plain
`docker compose -f docker-compose.prod.yml down` (no `-v`) stops the stack but keeps your data.
Postgres data lives in a named volume mounted at `/var/lib/postgresql`, so it survives
container rebuilds and image upgrades.

### Backups (optional)

The data is a refetchable cache of Warcraft Logs, but re-ingesting spends rate-limit budget and
time. A periodic `pg_dump` off-box is cheap insurance:

```bash
docker compose -f docker-compose.prod.yml exec db pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" \
  | gzip > backup-$(date +%F).sql.gz
```

### Alternative: managed database

To offload Postgres later, point `DATABASE_URL` at a managed Postgres (e.g. DO Managed
Database) and remove the `db` service + `pgdata` volume from the compose file. Keep the app and
DB in the same region so internal traffic stays free.
