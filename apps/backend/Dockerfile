# Production image for the Fastify backend (API + scheduler + backfill worker).
# Built from the REPO ROOT so npm workspaces (@wcl/shared) resolve. In compose:
#   build: { context: ., dockerfile: apps/backend/Dockerfile }

# ---- build stage ----
FROM node:20-slim AS build
WORKDIR /app

# openssl is required by Prisma's query engine.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

# Install all workspace deps (root + packages/* + apps/*) using the lockfile.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN npm ci

# Copy sources needed to build the backend + shared.
COPY packages/shared ./packages/shared
COPY apps/backend ./apps/backend

# Build shared types, generate the Prisma client, then compile the backend to dist/.
RUN npm run build -w @wcl/shared \
 && npm run generate -w @wcl/backend \
 && npm run build -w @wcl/backend

# ---- runtime stage ----
FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

# Bring the whole built workspace (node_modules incl. the generated Prisma client, dist output,
# prisma schema + migrations). Simple and reliable for a small app.
COPY --from=build /app ./

WORKDIR /app/apps/backend

# On start: apply pending migrations, then launch the server (which starts the scheduler +
# backfill worker if their env flags are set).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
