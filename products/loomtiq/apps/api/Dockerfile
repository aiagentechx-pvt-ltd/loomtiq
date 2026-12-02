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
EXPOSE 3000

# The migration runner discovers each module's migrations from the source tree,
# and the API reads packs/industry/apparel at start, so the image keeps the
# whole workspace (including packs/). Run migrations before each rollout with:
#   node platform/db/dist/migrate-cli.js
CMD ["node", "products/loomtiq/apps/api/dist/main.js"]
