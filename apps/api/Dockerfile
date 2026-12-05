# HostBridge API image for local and private-network use (decision D-12 follow-up).
# Build context is the repository root (it needs the workspace files and packages/shared):
#   docker compose --env-file infrastructure/.env -f infrastructure/docker-compose.yml build api
FROM node:24-bookworm-slim

ENV CI=true
RUN corepack enable
WORKDIR /app

# Install dependencies first so this layer is cached until a package file changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/desktop/package.json apps/desktop/
COPY packages/shared/package.json packages/shared/
RUN corepack prepare --activate \
    && pnpm install --frozen-lockfile --filter "@hostbridge/api..."

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api

WORKDIR /app/apps/api
USER node
EXPOSE 8787
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# The API runs from source with tsx (the same entry as `pnpm dev`, without file watching).
CMD ["node_modules/.bin/tsx", "src/dev.ts"]
