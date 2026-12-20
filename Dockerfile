# One Dockerfile, three runtime targets (api, worker, web) sharing a single build stage.
# Each runtime inherits the build workspace, including development dependencies.

# Debian slim, not Alpine: onnxruntime-node (used by transformers.js) ships glibc binaries only.
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.15.0
WORKDIR /app

FROM base AS build
# `pnpm fetch` only needs the lockfile, so this layer stays cached until dependencies change.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile
RUN pnpm --filter @ideascope/api --filter @ideascope/worker --filter @ideascope/web build

FROM build AS api
ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]

FROM build AS worker
ENV NODE_ENV=production
CMD ["node", "apps/worker/dist/index.js"]

FROM build AS web
ENV NODE_ENV=production
EXPOSE 3000
WORKDIR /app/apps/web
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000"]
