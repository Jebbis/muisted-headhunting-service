# Deploy — running the app on a fresh server

Step-by-step to get **Muisted Headhunting Service** running on a new Linux server (e.g. a
DigitalOcean Droplet) from scratch. For updating an already-running server, see `UPDATE.md`.

The app is three Docker containers: **Postgres + Fastify backend + Caddy**. Caddy serves the
built React SPA and reverse-proxies `/api` to the backend.

---

## 0. Prerequisites

- A Linux server (Ubuntu 24.04 recommended). **≥ 1 GB RAM recommended.** On a 512 MB Droplet you
  MUST add swap (step 4) or the build will be killed.
- Your Warcraft Logs API **client id + secret** (from <https://www.warcraftlogs.com/api/clients/>).
- SSH access to the server.

---

## 1. SSH into the server

From your PC (PowerShell):

```powershell
ssh root@YOUR_SERVER_IP
```

Everything below runs **on the server** (prompt looks like `root@host:~#`).

## 2. Install Docker, git, Node

```bash
sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
sudo systemctl enable --now docker
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

Node is needed only to build the frontend (the backend builds inside Docker).

## 3. Clone the repo

```bash
git clone https://github.com/Jebbis/muisted-headhunting-service.git
cd muisted-headhunting-service
```

## 4. Add swap (REQUIRED on ≤ 1 GB RAM servers)

Skip if the server has ≥ 2 GB RAM. Otherwise the TypeScript build gets OOM-killed:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h   # confirm the "Swap:" line shows 2.0Gi
```

## 5. Create the production env file

```bash
cp .env.prod.example .env.prod
nano .env.prod
```

Fill in (everything else has sane defaults):

- `POSTGRES_PASSWORD` — a strong password
- `DATABASE_URL` — must contain the **same** password, e.g.
  `postgresql://wcl:YOUR_PASSWORD@db:5432/wcl?schema=public`
- `WCL_CLIENT_ID` / `WCL_CLIENT_SECRET` — your WCL API credentials

Save in nano: **Ctrl+O**, Enter, **Ctrl+X**.

> ⚠️ **Every** `docker compose` command for this project must include `--env-file .env.prod`,
> or the variables come through blank.

## 6. Build the frontend

```bash
npm ci && npm run shared:build && npm run build -w @wcl/frontend
```

Produces `apps/frontend/dist`, which Caddy serves.

## 7. Launch the stack

```bash
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```

First run takes a few minutes (pulls images, builds the backend image). On success you'll see
three `✔ Container ... Started/Healthy` lines. The backend applies DB migrations automatically
on start.

Confirm it's healthy:

```bash
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs backend --tail 20
```

Look for `All migrations have been successfully applied.` and `Server listening`.

## 8. Open it

Visit **`http://YOUR_SERVER_IP`**. The frontend loads. Leaderboards will show a 404/"no data"
until the first guild is ingested — that's expected on an empty database.

> Firewall: if enabled, allow ports **80** and **443**.

---

## 9. Add guilds (start ingesting data)

A brand-new database is empty. Add guilds to track; the backfill worker (running in-process)
then fetches their data from WCL automatically. It **syncs the tier catalog on its own** before
the first ingest — no manual step needed.

### Option A — seed the full curated list (all 57 guilds) — recommended

One command runs the built-in seed inside the backend container. It resolves every guild in the
curated list against WCL and inserts them as `pending` (cheap, ~1 point each):

```bash
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml exec backend npm run seed:prod
```

You'll see a `✓ <guild> → id …` line per guild and a `57 added` summary. (To change which
guilds are in the list, edit `apps/backend/src/scripts/seedGuilds.ts` and redeploy the backend.)

### Option B — add a few by hand (e.g. to test first)

Use the Add-guild form in the UI, or:

```bash
for g in 'Slack|Stormreaver' 'Muisted|Stormreaver' 'Tony Halme Pro Skater|Stormreaver'; do
  name="${g%|*}"; realm="${g#*|}"
  curl -s -X POST http://localhost/api/guilds -H "Content-Type: application/json" \
    -d "{\"name\":\"$name\",\"realm\":\"$realm\",\"region\":\"EU\"}" -w " <- %{http_code}\n"; echo ""
done
```

Either way, guilds start as `pending` and the worker picks them up.

**Watch the worker fetch** (Ctrl+C stops the log view, not the worker):

```bash
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs backend -f --since 1m
```

You'll see `[backfill] <guild> zone 44: deaths…` / `parses…` and `[rate-limit …]` lines, then
`[backfill] <guild>: done (active)`. Ingestion is **slow and rate-limited** (~600 death-table
calls per guild; budget is 3600/hour) — expect hours for many guilds. It runs unattended and
pauses when the budget is low, resuming after the hourly reset. Data appears in the UI as each
guild flips to `active`.

---

## Operations cheatsheet

All commands from the repo dir, with `--env-file .env.prod`:

```bash
# status of the three containers
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml ps

# live backend logs
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs backend -f

# stop the stack (keeps data)
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml down

# guild count / statuses
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T db \
  psql -U wcl -d wcl -c 'SELECT "trackingStatus", count(*) FROM "Guild" GROUP BY 1;'
```

> ⚠️ **Never run `docker compose down -v`** — the `-v` flag deletes the `pgdata` volume (the
> whole database). Plain `down` (no `-v`) is safe.

### Backup (optional)

```bash
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml exec -T db \
  pg_dump -U wcl -d wcl | gzip > backup-$(date +%F).sql.gz
```

---

## Optional: domain + HTTPS

The default `Caddyfile` serves plain HTTP on the server IP (no domain needed). To add a domain:

1. Point an `A` DNS record at the server IP.
2. In `Caddyfile`, replace `:80 {` with `your-domain.com {`.
3. Re-run the launch command (step 7). Caddy issues a Let's Encrypt cert automatically.
