# Runbook: deploy loomtiq on the droplet

| Field          | Value                                                |
| -------------- | ---------------------------------------------------- |
| Status         | Draft: never exercised                               |
| Owner          | The owner (CTO office)                               |
| Written        | 7 Dec 2026, task DEP-T03 (issue #135)                |
| Last exercised | Never                                                |
| Severity       | SEV3: a new demo install; nothing else depends on it |

This is the one document an operator follows to put the demo on the existing droplet through the infra repository, and to undo it. It holds names only. Never write a secret value, a real connection string or the contents of `config.env` here; the operator gets each value where the tables say.

**Every live step needs the owner's approval first.** Each one is marked LIVE. The infra repository changes are written on a branch there and approved before they merge ([deploy plan](../tasks/deploy/README.md), step 4). This task changes no infra file.

**Owner inputs (answered 8 Dec 2026, issue #135):**

1. **Droplet size** (D1): Basic, 4 vCPUs, 8 GB RAM, 160 GB disk. See [Memory](#memory).
2. **Image access** (D4): the images stay private. The droplet logs in to GHCR as an account that can read this repository, with a classic token holding `read:packages`. Confirm with one `docker pull` before the first roll; a refusal means the token has expired.

**Unverified** (the repositories do not show it; check at the point named): the PostgreSQL 18 data path; hop count 2; HTTP-01 through the Cloudflare proxy; how Cloudflare treats the API's outbound calls to IAM; `web-app-headers` against the bundle. Each is marked again where it matters.

## Naming rule

Every compose service, volume, network, router, middleware and compose variable this install adds starts with `loomtiq`. Nothing may reuse a name that already exists in the infra repository. Before writing the branch, search the infra compose file, `traefik/dynamic/middlewares.yml` and `scripts/lib/deploy-lib.sh` for each new name. Names that already exist and that loomtiq uses as they are, without changing them: the network `aiagentechx-net`, and the middlewares `inflight-conn`, `inflight-conn-high`, `ratelimit-global`, `ratelimit-api`, `ratelimit-api-strict`, `ratelimit-login`, `body-limit` and `web-app-headers`.

## Hosts

| Host                         | Serves                                                           |
| ---------------------------- | ---------------------------------------------------------------- |
| `loomtiq.aiopsxpert.com`     | The web app; `/v1` and `/auth` route to the API on the same host |
| `api-loomtiq.aiopsxpert.com` | The API, for outside callers                                     |
| `iam-loomtiq.aiopsxpert.com` | IAM                                                              |

## Services

Add these to the infra `docker-compose.yml`.

| Service            | Image                  | Listens on              | Networks                                 | Health (inside the container)                                                  |
| ------------------ | ---------------------- | ----------------------- | ---------------------------------------- | ------------------------------------------------------------------------------ |
| `loomtiq-postgres` | `postgres:18` (D1)     | 5432, no published port | `loomtiq-internal` only                  | `pg_isready`                                                                   |
| `loomtiq-api`      | `${LOOMTIQ_API_IMAGE}` | `PORT` 3000             | `loomtiq-internal` and `aiagentechx-net` | `GET /health` (unversioned, checks the database), through `node -e fetch(...)` |
| `loomtiq-iam`      | `${LOOMTIQ_IAM_IMAGE}` | `IAM_PORT` 3100         | both                                     | `GET /health` (no database check), through `node -e fetch(...)`                |
| `loomtiq-web`      | `${LOOMTIQ_WEB_IMAGE}` | 8080 (nginx)            | `aiagentechx-net`                        | `GET /healthz`, through `wget`                                                 |
| `loomtiq-migrate`  | the API image          | none                    | `loomtiq-internal`                       | One-shot, `restart: "no"`, command `node platform/db/dist/migrate-cli.js`      |

- The Node images have no `wget` or `curl`, so their health checks use `node -e fetch(...)`; the local `compose.yaml` does the same for IAM. The nginx image has `wget`.
- Only the HTTP services join `aiagentechx-net`. `loomtiq-postgres` is reachable only from the loomtiq services, on the private network `loomtiq-internal`.
- The API needs outbound internet. Its server-side calls to IAM use the public issuer URL, so they leave through the droplet's edge and return.
- Do not add the loomtiq services to Traefik's `depends_on`. Label discovery makes it unnecessary, and editing it may recreate the shared proxy and drop every host for a moment.
- Every new service, including the one-shot, gets a limit in `docker-compose.prod.yml`; a service without one runs uncapped. Proposed: PostgreSQL 512M, API 512M, IAM 256M, web 128M, migrate 512M.

**Volumes**

| Volume                  | Mounted at                                                | Holds                                                        |
| ----------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
| `loomtiq-postgres-data` | the PostgreSQL data directory (see below)                 | Both databases: `loomtiq` (the product) and `iam` (identity) |
| `loomtiq-files`         | `/var/lib/loomtiq/files` on the API (`FILE_STORAGE_PATH`) | Uploaded files (D6)                                          |

Run **one API instance only** while file storage is local. An object store comes later.

**PostgreSQL 18 data path (D2).** Mount the volume at `/var/lib/postgresql`, as the local `compose.yaml` does. The 18 image refuses to start with a volume at `/var/lib/postgresql/data`. Not yet checked on the server: after the first start, read `PGDATA` inside the container and confirm the volume holds the data, not an unnamed volume the image created for itself.

**The `iam` database.** `platform/iam/docker/init-iam.sh` creates the `iam` role and database on the first start of an empty data volume, and only then. It reads `IAM_DB_PASSWORD` and refuses to run without it. Mount it read-only at `/docker-entrypoint-initdb.d/10-init-iam.sh`, and give the container `IAM_DB_PASSWORD` from `LOOMTIQ_IAM_DB_PASSWORD`. It does not run again on a volume that already holds data.

## Images

CI builds three images on every push to `main` ([`docker-build.yml`](../../.github/workflows/docker-build.yml)) and pushes each with two tags:

| Image                                     | Dockerfile                             |
| ----------------------------------------- | -------------------------------------- |
| `ghcr.io/aiagentechx-pvt-ltd/loomtiq-api` | `products/loomtiq/apps/api/Dockerfile` |
| `ghcr.io/aiagentechx-pvt-ltd/loomtiq-web` | `products/loomtiq/apps/web/Dockerfile` |
| `ghcr.io/aiagentechx-pvt-ltd/loomtiq-iam` | `platform/iam/Dockerfile`              |

- Tags: `sha-<short7>` (the first seven characters of the commit) and `sha-<short7>-dev`. For the demo the first deploy pins the plain `sha-<short7>` tag, without the alpha, rc and production rings (D3). Promotion comes later.
- Deploy all three images from the same commit with `bash scripts/deploy.sh --service <name> --sha <short7>`, in the order `loomtiq-iam`, `loomtiq-api`, `loomtiq-web`. The pin lands in the infra repo's `promote.state` and feeds `LOOMTIQ_API_IMAGE`, `LOOMTIQ_IAM_IMAGE` and `LOOMTIQ_WEB_IMAGE`.
- Use `deploy.sh`, not `promote.sh`, for loomtiq: only `deploy.sh` starts `loomtiq-postgres` and runs `loomtiq-migrate` before `loomtiq-api` rolls. `promote.sh` recreates one service and skips the migration, so a new image could start against an old schema. Until the promote path runs the migration too, every loomtiq deploy goes through `deploy.sh`.
- In the infra repo, `loomtiq-api`, `loomtiq-iam` and `loomtiq-web` are registered in `DL_SERVICES`, `dl_image_var` and the allow-lists of its workflows. `loomtiq-postgres` and `loomtiq-migrate` are not in `DL_SERVICES`, because that list assumes an image to promote.
- The migrate service uses the API image. The files it runs are in the image: `platform/db/dist/migrate-cli.js`, `products/loomtiq/apps/api/dist/demo-seed.js` and (in the IAM image) `platform/iam/dist/provision-first-owner.js`.
- **Owner input needed (D4):** the infra deploy pulls from GHCR with its own token. The repositories do not show whether that token can read the loomtiq packages. Test with `docker manifest inspect` on one image before the deploy. If it cannot, the owner decides how access is granted; never share or borrow another account's token.

## Environment variables

Names only. Where the operator gets each value is in the last column.

**Compose variables** (the interpolation sources, all `LOOMTIQ_*`)

| Name                                                          | Kind                         | Where the value comes from                                   |
| ------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------ |
| `LOOMTIQ_API_IMAGE`, `LOOMTIQ_WEB_IMAGE`, `LOOMTIQ_IAM_IMAGE` | `config.env`                 | The pin from `scripts/deploy.sh --sha`                       |
| `LOOMTIQ_PG_USER`, `LOOMTIQ_PG_DB`                            | `config.env`                 | The operator chooses; recorded in `config.env`               |
| `LOOMTIQ_ACCESS_BOOTSTRAP_OWNER`                              | `config.env`                 | Empty by default; `true` only during the first sign-in       |
| `LOOMTIQ_PG_PASSWORD`                                         | `secrets/production.env.enc` | Generated by the operator (`<generated>`)                    |
| `LOOMTIQ_APP_DB_PASSWORD`                                     | secrets                      | Generated; becomes the `loomtiq_app` password                |
| `LOOMTIQ_IAM_DB_PASSWORD`                                     | secrets                      | Generated; becomes the `iam` role password                   |
| `LOOMTIQ_BETTER_AUTH_SECRET`                                  | secrets                      | Generated, at least 32 characters; one value for IAM and API |
| `LOOMTIQ_AUTH_SESSION_KEY`                                    | secrets                      | Generated, 32 random bytes in base64                         |
| `LOOMTIQ_FILE_UPLOAD_SIGNING_KEY`                             | secrets                      | Generated, base64, at least 32 bytes                         |

Generate each secret on a workstation with the age key, per the infra deployment guide. Hex values are safe inside a connection URL; base64 may hold characters that break one, so database passwords are hex.

**`loomtiq-postgres` container:** `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `IAM_DB_PASSWORD`.

**API container** (schema: `products/loomtiq/apps/api/src/env.ts`)

| Name                            | Value                                                                                        |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `NODE_ENV`                      | `production`                                                                                 |
| `PORT`                          | `3000`                                                                                       |
| `DATABASE_URL`                  | `postgresql://loomtiq_app:<LOOMTIQ_APP_DB_PASSWORD>@loomtiq-postgres:5432/<LOOMTIQ_PG_DB>`   |
| `IAM_DATABASE_URL`              | `postgresql://iam:<LOOMTIQ_IAM_DB_PASSWORD>@loomtiq-postgres:5432/iam`                       |
| `BETTER_AUTH_SECRET`            | from `LOOMTIQ_BETTER_AUTH_SECRET`                                                            |
| `IAM_BASE_URL`                  | `https://iam-loomtiq.aiopsxpert.com`                                                         |
| `IAM_API_AUDIENCE`              | `https://api-loomtiq.aiopsxpert.com`                                                         |
| `IAM_WEB_CLIENT_ID`             | a literal, the same on both services; not an interpolation                                   |
| `IAM_DISPLAY_NAME`              | a literal, the same on both services                                                         |
| `AUTH_REDIRECT_URI`             | `https://loomtiq.aiopsxpert.com/auth/callback`                                               |
| `AUTH_POST_LOGOUT_REDIRECT_URI` | `https://loomtiq.aiopsxpert.com/`                                                            |
| `AUTH_WEB_ORIGIN`               | `https://loomtiq.aiopsxpert.com`                                                             |
| `AUTH_SESSION_KEY`              | from `LOOMTIQ_AUTH_SESSION_KEY`                                                              |
| `TRUSTED_PROXY_HOPS`            | `2` (required in production; unverified, see [Gates](#gates-before-anyone-signs-in))         |
| `ACCESS_BOOTSTRAP_OWNER`        | from `LOOMTIQ_ACCESS_BOOTSTRAP_OWNER`; `false` when empty                                    |
| `FILE_STORAGE`                  | `local` (the default)                                                                        |
| `FILE_STORAGE_PATH`             | `/var/lib/loomtiq/files`                                                                     |
| `FILE_UPLOAD_SIGNING_KEY`       | from `LOOMTIQ_FILE_UPLOAD_SIGNING_KEY`                                                       |
| `PRINT_ALLOWED_NETWORKS`        | the printers' IPv4 ranges, such as `192.168.10.0/24`; empty (the default) turns printing off |
| `EDITION`                       | the industry and country templates, such as `apparel`; empty (the default) means `apparel`   |

loomtiq does not use Redis.

**Label printing (ADR-0033 D3, D9).** `PRINT_ALLOWED_NETWORKS` lists the ranges the label printers sit in, comma-separated, and no range wider than a /8. The API container also needs a network route to each printer on TCP port 9100: on the premises, or by a site VPN to the droplet. Without the route a print answers `printer_unreachable`. A relay is not built and needs its own decision.

**Edition (ADR-0035).** An apparel deployment needs no `EDITION`. A deployment for another industry sets it before its first start: without it, the API starts as apparel, and only the log line `edition: ...` shows it. Changing the industry of a deployment that holds stock is not supported.

**IAM container** (schema: `platform/iam/src/env.ts`)

| Name                                    | Value                                                               |
| --------------------------------------- | ------------------------------------------------------------------- |
| `NODE_ENV`                              | `production`                                                        |
| `IAM_PORT`                              | `3100`                                                              |
| `IAM_DATABASE_URL`                      | the same as the API's `IAM_DATABASE_URL`                            |
| `BETTER_AUTH_SECRET`                    | the same value as the API's                                         |
| `IAM_BASE_URL`                          | `https://iam-loomtiq.aiopsxpert.com`                                |
| `IAM_WEB_CLIENT_ID`, `IAM_DISPLAY_NAME` | the same literals as the API's                                      |
| `IAM_SIGN_IN_BRAND`                     | optional: the sign-in page's brand panel (JSON)                     |
| `IAM_WEB_REDIRECT_URIS`                 | `https://loomtiq.aiopsxpert.com/auth/callback`                      |
| `IAM_WEB_POST_LOGOUT_REDIRECT_URIS`     | `https://loomtiq.aiopsxpert.com/`                                   |
| `IAM_API_AUDIENCE`                      | `https://api-loomtiq.aiopsxpert.com`                                |
| `IAM_TRUSTED_ORIGINS`                   | `https://loomtiq.aiopsxpert.com,https://iam-loomtiq.aiopsxpert.com` |
| `IAM_TRUSTED_PROXY_HOPS`                | `2` (required in production)                                        |
| `IAM_ENVIRONMENT_LABEL`                 | optional: a label shown on the sign-in page                         |

Never set `IAM_SEED_*` in production: the seed runs only when `NODE_ENV` is `development`.

**Web container:** none. The build is the same everywhere and reaches the API by relative URL.

**`loomtiq-migrate` only:** `MIGRATION_DATABASE_URL` (the database superuser, from `LOOMTIQ_PG_USER` and `LOOMTIQ_PG_PASSWORD`) and `DATABASE_URL` (as the API's). The superuser URL is on this one-shot service and nowhere else, so the API never holds it.

**First install only:** `IAM_FIRST_OWNER_LOGIN_ID`, `IAM_FIRST_OWNER_PASSWORD`, `IAM_FIRST_OWNER_ORG_SLUG`, `IAM_FIRST_OWNER_ORG_NAME`, `IAM_FIRST_OWNER_HOSTS`. They are never stored in `config.env` or the secrets file. The operator exports them in the shell and passes each by name (see [First owner](#first-owner)).

## Values that must match

| Rule                                                                                         | Enforced at                                                                                                                                     |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUTH_REDIRECT_URI` equals the one entry of `IAM_WEB_REDIRECT_URIS`                          | IAM's OIDC client registration; a mismatch makes sign-in loop or fail                                                                           |
| `AUTH_POST_LOGOUT_REDIRECT_URI` equals `IAM_WEB_POST_LOGOUT_REDIRECT_URIS`                   | The same                                                                                                                                        |
| `AUTH_WEB_ORIGIN` is the web host; `IAM_TRUSTED_ORIGINS` lists the web host and the IAM host | `platform/iam/src/env.ts` (`IAM_TRUSTED_ORIGINS`)                                                                                               |
| `IAM_BASE_URL` is the IAM origin, with no path, on both services                             | `platform/iam/src/env.ts` ("must be an origin with no path"); the API appends `/api/auth` (`apps/api/src/env.ts`)                               |
| `IAM_API_AUDIENCE` is the API host, on both services                                         | Both env schemas; IAM puts it in the token, the API checks it                                                                                   |
| `IAM_WEB_CLIENT_ID`, `IAM_DISPLAY_NAME` and `BETTER_AUTH_SECRET` are identical on both       | Both env schemas; a difference breaks token checks                                                                                              |
| `IAM_FIRST_OWNER_HOSTS` includes `iam-loomtiq.aiopsxpert.com`                                | IAM finds the customer from the request `Host` ([IAM README](../../platform/iam/README.md), "Host per customer"); Traefik passes `Host` through |
| Both databases are on one server the API can reach                                           | The API reads the IAM database directly (`IAM_DATABASE_URL`)                                                                                    |
| The API calls IAM at the public issuer URL                                                   | `IAM_BASE_URL`. The call leaves through the droplet's edge and returns, so it depends on DNS and Cloudflare, not only the Docker network        |
| Cookies are host-only                                                                        | The session cookie belongs to the web host, because `/auth` is routed there                                                                     |

## Traefik

Routers, services and middlewares are created from labels on the compose services. Each router uses `entrypoints=websecure`, the `letsencrypt` certificate resolver, and the service's `default-transport@file`. Nothing here needs `stream-transport`.

| Router               | Rule                                                                                                                                                  | Priority | Middlewares                                                                       | Service and port    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------- | ------------------- |
| `loomtiq-web`        | `Host(loomtiq.aiopsxpert.com)`                                                                                                                        | 10       | `inflight-conn`, `ratelimit-global`, `web-app-headers` (check against the bundle) | `loomtiq-web`, 8080 |
| `loomtiq-spa-api`    | `Host(loomtiq.aiopsxpert.com)` and (`PathPrefix(/v1)` or `PathPrefix(/auth)`)                                                                         | 100      | `inflight-conn-high`, `ratelimit-api`, `body-limit`                               | `loomtiq-api`, 3000 |
| `loomtiq-api`        | `Host(api-loomtiq.aiopsxpert.com)`                                                                                                                    | 50       | the same three                                                                    | `loomtiq-api`, 3000 |
| `loomtiq-iam`        | `Host(iam-loomtiq.aiopsxpert.com)`                                                                                                                    | 10       | `inflight-conn`, `ratelimit-api-strict`, `loomtiq-iam-headers` (new)              | `loomtiq-iam`, 3100 |
| `loomtiq-iam-signin` | `Host(iam-loomtiq.aiopsxpert.com)` and a `Path` for each browser sign-in POST: `/api/auth/sign-in/employee-code`, `/api/auth/sign-in/change-password` | 100      | the IAM row's three plus `ratelimit-login`                                        | `loomtiq-iam`, 3100 |

- **Login limiter (D5).** On the web host's `/auth`, use `ratelimit-api` plus IAM's own password throttle. Do not use the 5-per-minute `ratelimit-login` there: many clerks behind one office address would hit it at a shift change. `ratelimit-login` is only on the two sign-in POST paths of the IAM host.
- **Never** put `ratelimit-login` on the whole `/api/auth` prefix of IAM. The API's server-side token call (the OIDC token endpoint under `/api/auth`, registered in `platform/iam/src/auth.ts`) comes from one address and would share one bucket across all users.
- **Do not attach `iam-api-headers`** to loomtiq IAM. Its `default-src 'none'` blocks the sign-in page, which has inline style and script, and IAM sets no content security policy itself. Propose `loomtiq-iam-headers` in `traefik/dynamic/middlewares.yml`. Leave `form-action 'self'` out unless a test shows the sign-in post never ends in a redirect to the web host.
- **Web headers (unverified against the bundle).** `web-app-headers` has no `font-src`, so a `data:` font is blocked, and no `worker-src`. The entrypoint-wide `Permissions-Policy: camera=()` blocks the browser camera. A search of `core/`, `platform/` and `products/` finds no `getUserMedia`, `mediaDevices` or `BarcodeDetector`, so file-input photos are unaffected, and in-browser scanning does not exist yet. If the bundle needs a looser policy, add a `loomtiq-web-headers` middleware; do not edit the shared one.

## Cloudflare and certificates

Zone `aiopsxpert.com`. The operator creates three proxied A records (`loomtiq`, `api-loomtiq`, `iam-loomtiq`) pointing at the droplet; the address comes from the owner's droplet console, not from this repository. SSL mode is Full (strict).

Traefik issues a certificate per router (D7). The plan is HTTP-01 through the proxied record. **Unverified:** that HTTP-01 passes through the Cloudflare proxy for these hosts. If it fails, fall back to DNS-01, which needs a Cloudflare DNS token in the infra secrets (a new secret; the owner approves it).

## Backups

The infra script `scripts/backup-postgres.sh` dumps the databases it lists from the shared cluster. loomtiq has its own server, so the infra branch changes `scripts/backup-postgres.sh` and `scripts/restore-postgres.sh` to dump both loomtiq databases (`loomtiq`, `iam`) from `loomtiq-postgres` and to archive the `loomtiq-files` volume (D6).

- Until that change is merged, the files volume and the new server have **no backup**. Do not load demo data you cannot lose before it is.
- Restore: run the restore script for one database at a time, against `loomtiq-postgres`. Stop the API first. Restore the files volume from its archive. Test a restore into a scratch database before the first real demo.
- Backup policy beyond these entries is out of scope.

## Infra repository change set

Written on a branch in the infra repository and approved before merge. Not done here.

- Compose: the four services and the one-shot, the private network `loomtiq-internal`, and both volumes.
- `docker-compose.prod.yml`: limits for all five.
- `config.env` and the secrets file: the names above.
- `scripts/lib/deploy-lib.sh`: registry and image variables.
- `scripts/deploy.sh`: start `loomtiq-postgres` and wait for it; run the migrate step before `loomtiq-api` rolls. The migrate step is explicit because `deploy.sh` rolls a service with `--no-deps --force-recreate`, so a `depends_on` on a finished migrate service never runs.
- `scripts/health-check.sh`; `scripts/backup-postgres.sh` and `scripts/restore-postgres.sh`.
- The `deploy.yml`, `4-promote-to-production.yml` and `image-scan.yml` allow-lists.
- `traefik/dynamic/middlewares.yml`: `loomtiq-iam-headers`.
- `platform-tests/registry/02-tag-conventions.sh`: add loomtiq.

## Live steps checklist

Every step needs the owner's approval before it is done. Do them in order.

1. [ ] LIVE, owner approval needed: take a manual droplet snapshot, and run `scripts/backup-postgres.sh` once on the droplet and check the files. The shared cluster is not changed by this plan, but the proxy and the compose project are.
2. [ ] Not live: the infra branch with the change set, reviewed and approved; `docker compose config` clean; `bash platform-tests/run.sh` passes (it includes the provider-discovery test).
3. [ ] LIVE, owner approval needed: add the secrets to `secrets/production.env.enc` and the names to `config.env`.
4. [ ] LIVE, owner approval needed: Cloudflare records and SSL mode (see above).
5. [ ] LIVE, owner approval needed: merge the infra branch, then run `scripts/deploy.sh --service <name> --sha <short7>` for `loomtiq-iam`, `loomtiq-api` and `loomtiq-web` in that order. The first run starts `loomtiq-postgres`, which runs `init-iam.sh` on its first start; check the data path (D2). The API's run applies the migration first.
6. [ ] LIVE, owner approval needed: check the step 5 runs. `loomtiq-migrate` ran once before the API rolled: it applies the schema and creates the `loomtiq_app` role with the password in its `DATABASE_URL`. All three services are healthy and run the same `sha-<short7>`.
7. [ ] LIVE, owner approval needed: the gates below, before anyone signs in.
8. [ ] LIVE, owner approval needed: [First owner](#first-owner).
9. [ ] LIVE, owner approval needed: turn bootstrap off (below).
10. [ ] LIVE, owner approval needed: [demo data](#demo-data).

### Gates before anyone signs in

- The web host returns the app. `/assets/gone.js` returns 404. An unauthenticated `GET /v1/purchasing/inbound-board` returns the API's JSON 401, not HTML. `/auth/login` redirects to the IAM host.
- **Client address (unverified, D8).** One request shows the resolved client address in IAM's audit row or the API's log. Expected: `TRUSTED_PROXY_HOPS` and `IAM_TRUSTED_PROXY_HOPS` both 2 (Cloudflare, then Traefik with trusted IPs; 1 if the records are DNS only). Both hosts share one path, so one number fits both. If the address shown is a Cloudflare or proxy address, correct the number and roll.
- **Edge (unverified, D5).** The API's outbound call to IAM is not challenged by Cloudflare's bot protection. If it is, sign-in fails after the redirect; add a skip rule for the API's calls, with the owner's approval.
- A sign-in round trip in a browser, with no content security policy errors in the console.
- A photo upload through the web host succeeds and the file reads back.

### First owner

Export the five `IAM_FIRST_OWNER_*` names in the shell (the operator chooses the values; the password is temporary: 72 hours, changed at first sign-in). IAM finds the customer by host, so `IAM_FIRST_OWNER_HOSTS` must include the IAM host. Then, from the infra directory:

```bash
docker compose run --rm --no-deps \
  -e IAM_FIRST_OWNER_LOGIN_ID -e IAM_FIRST_OWNER_PASSWORD \
  -e IAM_FIRST_OWNER_ORG_SLUG -e IAM_FIRST_OWNER_ORG_NAME \
  -e IAM_FIRST_OWNER_HOSTS \
  loomtiq-iam node platform/iam/dist/provision-first-owner.js
```

Each `-e` names a variable and takes its value from the shell, so no value is on the command line. The command prints the organisation slug and login id only, and refuses a second run for the same organisation. Then set `LOOMTIQ_ACCESS_BOOTSTRAP_OWNER=true`, roll the API, sign in once, and set a new password ([API README](../../products/loomtiq/apps/api/README.md), "First install").

### Turn bootstrap off

Empty `LOOMTIQ_ACCESS_BOOTSTRAP_OWNER` and roll the API. Check that the first-owner names are in no file, then unset them in the shell. The temporary password lasts 72 hours.

### Demo data

```bash
docker compose exec loomtiq-api node products/loomtiq/apps/api/dist/demo-seed.js --yes
```

Add `--tenant-id` and `--user-id` if it cannot find the owner. It prints its target; read it first. It refuses when the tenant already has items. Then create the demo users on the Users screen and walk the demo script ([API README](../../products/loomtiq/apps/api/README.md), "Demo seed and reset").

## Rollback policy

- `scripts/rollback.sh loomtiq-api` returns a service to its previous image digest, and the deploy's own health gate does the same on failure.
- Migrations only go forward (AGENTS.md rule 7). After a migration has run, the old image runs against the new schema. Roll an image back **only after a backward-compatible migration**; otherwise roll forward with a fixed image (D11).
- Before a deploy that includes a new migration, say in the pull request whether it is backward compatible.

## Undo the install

LIVE, owner approval needed for each step.

1. Remove the three Cloudflare records. Traefik drops the routers when the containers stop.
2. Stop and remove the loomtiq services: `docker compose stop` then `docker compose rm` for the five names above. Do not use a command that touches other services.
3. Revert the infra branch merge. Remove the three loomtiq entries from `promote.state`.
4. Remove the volumes `loomtiq-postgres-data` and `loomtiq-files` only after the owner confirms that nothing in them is needed. This deletes the demo data for good.
5. Remove the `LOOMTIQ_*` names from `config.env` and the secrets file, and the private network once nothing uses it.

## Restore

See [Backups](#backups). Restore one database at a time, with the API stopped.

## Memory

- Limits already on the droplet: about 5.75 GiB (owner's figure, D1).
- Added by loomtiq: PostgreSQL 512M, API 512M, IAM 256M, web 128M, about 1.4 GiB; the migrate job adds 512M while it runs.
- The droplet has 8 GB, so the limits come to about 7.2 GiB of it: it fits, with little headroom. Before the first start, check real use (`docker stats --no-stream`, `free -m`); if under 1.5 GiB is free, lower the loomtiq limits, the API first.
- Fallback: a RAM-only resize, which stays reversible (unlike growing the disk). The owner accepted memory overcommit earlier ([deploy plan](../tasks/deploy/README.md)); that accepts risk of out-of-memory kills, not a larger droplet.

## Troubleshooting

| Symptom                                              | Cause and fix                                                                                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in loops back to the sign-in page               | A redirect URI differs between `AUTH_REDIRECT_URI` and `IAM_WEB_REDIRECT_URIS`. Make them equal and roll both                                        |
| IAM answers 404 on `/sign-in`                        | The host is not in the customer's hosts. Check `IAM_FIRST_OWNER_HOSTS` and that Traefik passes `Host`                                                |
| The audit row shows a proxy address, not the clerk's | Wrong hop count. See the client-address gate                                                                                                         |
| Uploaded files vanish after a redeploy               | The `loomtiq-files` volume is not mounted at `/var/lib/loomtiq/files`                                                                                |
| A tab shows "Something went wrong" after a deploy    | The tab is stale: it asked for a page file the deploy removed. See the [web README](../../products/loomtiq/apps/web/README.md) troubleshooting table |
| The API is unhealthy right after the first deploy    | The migration did not run, so the `loomtiq_app` role is missing. Run `loomtiq-migrate`                                                               |
| An image pull is denied                              | The infra token cannot read the package. See Images (D4)                                                                                             |
