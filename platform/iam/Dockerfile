FROM node:24.22.1-bookworm-slim

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.34.9 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY tools/workspace-plugin/package.json tools/workspace-plugin/package.json
# pnpm install runs this file as the prepare script.
COPY tools/git-hooks/install.mjs tools/git-hooks/install.mjs

RUN pnpm install --frozen-lockfile

COPY nx.json tsconfig.base.json tsconfig.json ./
COPY platform/iam platform/iam

RUN pnpm exec tsc -p platform/iam/tsconfig.build.json

# The code stays owned by root, so the running service cannot change it.
USER node
EXPOSE 3100

# Node, because the slim image has neither curl nor wget.
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.IAM_PORT || 3100}/health`).then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "platform/iam/dist/main.js"]
