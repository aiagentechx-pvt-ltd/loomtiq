# loomtiq web

The Vite React office app. Locally: `pnpm serve:web` (port 4200). Production image: nginx on port 8080; Traefik on the host routes `/v1` and `/auth` to the API — this image has no API proxy.

## Docker images

Build from the repository root (context is always `.`):

```bash
docker build -f products/loomtiq/apps/api/Dockerfile -t loomtiq-api .
docker build -f products/loomtiq/apps/web/Dockerfile -t loomtiq-web .
docker build -f platform/iam/Dockerfile -t loomtiq-iam .
```

Run (set the env each service needs from `.env.example`):

```bash
docker run --rm -p 3000:3000 --env-file .env loomtiq-api
docker run --rm -p 8080:8080 loomtiq-web
docker run --rm -p 3100:3100 --env-file .env loomtiq-iam
```

CI pushes `ghcr.io/aiagentechx-pvt-ltd/loomtiq-{api,web,iam}:sha-<7>-dev` and `:sha-<7>` from `main`.

To run these images on the droplet, follow the [droplet runbook](../../../../design/runbooks/deploy-droplet.md).

## Troubleshooting

| Symptom                                                                    | Cause and fix                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A screen shows "Something went wrong" with `Code SHELL-001` after a deploy | The tab asked for a page file that the deploy removed. The tab reloads itself once; if the panel still shows 30 seconds later, press Reload, then check that the deploy served the new `assets/` files.                                        |
| A screen shows "Something went wrong" with `Code SHELL-003`                | The branch's time zone could not be read, and screens date new documents by it. Press Reload. If it stays, check that `GET /auth/context` answers 200 with a `timeZone`: an API older than the web app leaves it out, so deploy the API first. |
