FROM node:24.22.1-bookworm-slim

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.34.9 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY tools/workspace-plugin/package.json tools/workspace-plugin/package.json

RUN pnpm install --frozen-lockfile

COPY nx.json tsconfig.base.json tsconfig.json ./
COPY platform/iam platform/iam

RUN pnpm exec tsc -p platform/iam/tsconfig.build.json

EXPOSE 3100

CMD ["node", "platform/iam/dist/main.js"]
