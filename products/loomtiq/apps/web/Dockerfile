FROM node:24.22.1-bookworm-slim AS build

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.34.9 --activate

COPY . .

RUN pnpm install --frozen-lockfile \
  && pnpm exec nx run loomtiq-web:build

FROM nginxinc/nginx-unprivileged:1.30.6-alpine

COPY products/loomtiq/apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/products/loomtiq/apps/web/dist /usr/share/nginx/html

EXPOSE 8080
