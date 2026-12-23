FROM node:24.22.1-bookworm-slim

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.34.9 --activate

COPY . .

RUN pnpm install --frozen-lockfile \
  && pnpm exec nx run-many -t build -p loomtiq-api platform-db --skip-nx-cache

ENV NODE_ENV=production
# Uploaded files when FILE_STORAGE is local (the default). Mount a persistent volume here, and the
# same one on every API instance: without it a redeploy loses the files.
ENV FILE_STORAGE_PATH=/var/lib/loomtiq/files
# A new, empty volume takes its owner from this folder, so the API can write to it as `node`.
RUN mkdir -p "$FILE_STORAGE_PATH" && chown node:node "$FILE_STORAGE_PATH"

# The code stays owned by root, so the running API cannot change it.
USER node
EXPOSE 3000

# Node, because the slim image has neither curl nor wget. Liveness only: a database outage must not restart the API.
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 3000}/health/live`).then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"]

# The migration runner discovers each module's migrations from the source tree,
# and the API reads packs/industry/apparel at start, so the image keeps the
# whole workspace (including packs/). Run migrations before each rollout with:
#   node platform/db/dist/migrate-cli.js
CMD ["node", "products/loomtiq/apps/api/dist/main.js"]
