# Update — applying code changes to the running server

How to push new code (frontend and/or backend) and apply it on the server **without losing the
database**. For first-time setup, see `DEPLOY.md`.

The flow is always: **commit + push on your PC → pull + rebuild on the server.** Your data lives
in a Docker volume and is untouched by any of this.

---

## On your PC — push the changes

From the project folder:

```bash
git add -A
git commit -m "describe the change"
git push
```

> `.env` / `.env.prod` are git-ignored and never pushed. Secrets stay only on the server.

---

## On the server — pull and apply

SSH in and go to the repo:

```bash
ssh root@YOUR_SERVER_IP
cd muisted-headhunting-service
git pull
```

Then apply, depending on **what changed**:

### A. Frontend only (anything under `apps/frontend`)

Rebuild the SPA and reload Caddy (which serves the static files):

```bash
npm ci && npm run shared:build && npm run build -w @wcl/frontend
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml restart caddy
```

No backend rebuild needed. Hard-refresh the browser (Ctrl+Shift+R) to bypass cache.

### B. Backend only (anything under `apps/backend`, incl. Prisma schema)

Rebuild the backend image and recreate the container. Migrations run automatically on start:

```bash
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build backend
```

Confirm it came up and migrated cleanly:

```bash
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml logs backend --tail 20
```

### C. Both frontend and backend

Do B, then the frontend build from A:

```bash
npm ci && npm run shared:build && npm run build -w @wcl/frontend
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build backend caddy
```

### D. Shared types only (`packages/shared`)

Both apps use them — rebuild everything (same as C).

---

## Notes & gotchas

- **`--env-file .env.prod` is required on every compose command** or variables come through blank.
- **Database is safe.** `up -d --build` and `restart` never touch the `pgdata` volume. Only
  `down -v` would delete it — never run that.
- **Schema/migration changes** (new Prisma migrations) apply automatically when the backend
  container starts (`prisma migrate deploy` in its entrypoint). Nothing manual to run.
- **Low-RAM servers:** the frontend `npm run build` and the backend Docker build both compile
  TypeScript. If a build gets "Killed", ensure swap is on (see `DEPLOY.md` step 4).
- **Rollback:** `git log` to find a good commit, `git checkout <sha>`, then re-apply (A/B/C).
  The DB is unaffected; only re-run migrations forward, so avoid checking out a commit older
  than the last applied migration unless you know what you're doing.

## Quick verification after any update

```bash
# all three containers up?
sudo docker compose --env-file .env.prod -f docker-compose.prod.yml ps
# API alive?
curl -s http://localhost/api/health
```
