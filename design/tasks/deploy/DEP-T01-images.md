# DEP-T01: Images for the web app, the API and IAM

| Field | Value |
| --- | --- |
| Module | Repository root (`.dockerignore`, `Dockerfile`), `products/loomtiq/apps/web/` (new `Dockerfile`, `nginx.conf`), `.github/workflows/` |
| Goal | GitHub Actions build and push three images from `main`: `ghcr.io/aiagentechx-pvt-ltd/loomtiq-api`, `loomtiq-web` and `loomtiq-iam`. No image can carry a local secret |
| Contract | None |
| Generator | None |
| Copy this | `products/loomtiq/apps/api/Dockerfile` and `platform/iam/Dockerfile` (pinned Node and pnpm versions); `.github/workflows/docker-build.yml` (build, SBOM, provenance) |
| Depends on | Nothing |
| Size | Small to medium: about 200 lines of config. **Stop rule: past 350, stop and tell the planner** |

**Design decisions**
1. **`.dockerignore`.** Add `.env`, `.env.*` (but keep `.env.example`), `.private`, `**/.env`, `*.pem`, `*.key`, `.claude` and `.cursor`. A `COPY . .` must never carry a secret or private planning file.
2. **Web image**, `products/loomtiq/apps/web/Dockerfile`. Multi-stage:
   - **Build stage:** the same Node and pnpm pins as the API image, `pnpm install --frozen-lockfile`, then `pnpm exec nx run loomtiq-web:build`.
   - **Serve stage:** `nginx` on a pinned, unprivileged Alpine image (`nginxinc/nginx-unprivileged` with an exact version) serving `dist` on port 8080.
   - **`nginx.conf`** next to the Dockerfile:
     - SPA fallback to `index.html`;
     - `index.html` sent with `Cache-Control: no-store` (as the dev `htmlNoStore` plugin does);
     - hashed assets under `/assets/` cached for a year, immutable;
     - `/healthz` returns 200.
   - **No API proxy** in nginx. Traefik routes `/v1` and `/auth` to the API container on the same host.
3. **The root `Dockerfile`** is a placeholder. Delete it, and update anything that points to it (workflows, docs).
4. **Workflows.**
   - `docker-build.yml`, `image-build.yml` and `_promote.yml` build a **matrix** of three images:
     - `api`: `products/loomtiq/apps/api/Dockerfile`;
     - `web`: `products/loomtiq/apps/web/Dockerfile`;
     - `iam`: `platform/iam/Dockerfile`.
   - The context is the repository root for all three.
   - The image name is `ghcr.io/aiagentechx-pvt-ltd/loomtiq-<image>`, from one `IMAGE_PREFIX` env value. This replaces the three placeholder image names.
   - Keep the existing tags (`sha-<7>-dev` and promotions), SBOM and provenance.
   - **Leave the `allowed_teams` placeholders alone.** They are set when the teams exist.
5. **The API image** keeps the whole workspace for migrations; `packs/` must be in it (the API reads `packs/industry/apparel` at start). Add a comment that says so. Don't change anything else.
6. **IAM image:** no change, apart from the matrix.

**Files:**
- Create `products/loomtiq/apps/web/Dockerfile` and `products/loomtiq/apps/web/nginx.conf`.
- Change `.dockerignore`, `.github/workflows/docker-build.yml`, `image-build.yml` and `_promote.yml`, and `products/loomtiq/apps/api/Dockerfile` (the comment only).
- Delete the root `Dockerfile`.
- Update `products/loomtiq/apps/web/README.md`, or the deploy section of the root README if there is one: how to build and run each image.

**Acceptance criteria and checks** (`DEP-T01 TC<n>`; there is no Docker on this machine, so the checks are static)
- **TC1** `.dockerignore` lists every pattern in decision 1. A check script or test is not needed. Paste the file in Done.
- **TC2** The web build still works: `pnpm exec nx run loomtiq-web:build`, and `dist/index.html` exists.
- **TC3** `nginx.conf` is valid. If `nginx` isn't installed, say so in Done. The planner checks it in CI after the export.
- **TC4** The workflows are valid YAML: run `npx --yes @action-validator/cli` (or `actionlint` if installed) on each changed workflow, and paste the result. No placeholder is left in an image name: `grep -rn -i "placeholder" .github/workflows` finds nothing.
- **TC5** `pnpm lint:local` and `pnpm readability:knip-jscpd`.

**Out of scope:** the infra repository, Kubernetes, the promotion teams, the mobile app, pushing anything.
