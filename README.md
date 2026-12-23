# loomtiq

An industry-neutral manufacturing platform: organisation, masters, inventory, purchasing, quality, production and shipping, with industry editions on top. Apparel is the first edition.

- **Plans and decisions:** [design/](design/README.md). Start with the [platform plan](design/platform-plan.md) and the [technical plan](design/technical-plan.md).
- **Rules for contributors and AI assistants:** [AGENTS.md](AGENTS.md).

## What is here

| Path | What it is |
| --- | --- |
| `platform/` | Technical building blocks. No domain logic. Never imports `core/` or `products/`. |
| `core/` | Industry-neutral business modules (inventory, workforce, access, org, …). |
| `packs/` | Industry and country configuration. Data only, never code. |
| `products/loomtiq/` | The product: API, web and mobile hosts, and industry modules. |
| `tools/` | Generators, lint rules and AI hook scripts. |
| `design/` | Plans, standards and decisions. |

Each package has a README that says what it does, what a host must provide, and what is not built yet.

## Requirements

- Node 24.22.1, pinned in `.nvmrc` and in `package.json` `engines`
- pnpm 10.34.9, pinned in `package.json` `packageManager`
- PostgreSQL 18 (Docker via `pnpm db:up`, or native via `pnpm db:setup:native`)

```bash
nvm use
corepack enable
corepack prepare pnpm@10.34.9 --activate
pnpm install
```

## First run

```bash
cp .env.example .env
pnpm db:up            # or: pnpm db:setup:native
pnpm db:migrate
pnpm db:migrate:check
pnpm db:rls:check
```

Local defaults come from `.env.example` (database and roles use the `loomtiq` names). `.env` is ignored by git.

The database volume is mounted at `/var/lib/postgresql`, where the PostgreSQL 18 image keeps its data. Compose names it after the checkout folder: `loomtiq_loomtiq_postgres` in a folder called `loomtiq` (`docker volume ls` shows it). If you already have that volume:

- **It never started** (the container exited with code 1): the volume holds no data. Run `pnpm db:up` again.
- **It holds a database of an older PostgreSQL version:** the container still exits, and your data stays in the volume. If you need the data, dump it with the old version first (17 in this example):

  ```bash
  docker run -d --name old-postgres -v loomtiq_loomtiq_postgres:/var/lib/postgresql/data postgres:17
  until docker exec old-postgres pg_isready; do sleep 1; done
  docker exec old-postgres pg_dumpall -U loomtiq > old-database.sql
  docker rm -f old-postgres
  ```

  Check that `old-database.sql` holds your data. Then `docker compose down -v` deletes the volume, and `pnpm db:up` makes a new one.

Then start the three services, each in its own terminal:

```bash
pnpm serve:iam
pnpm serve:api
pnpm serve:web
```

- **IAM:** <http://localhost:3100>. In development it seeds one login from the `IAM_SEED_*` settings in `.env.example`.
- **API:** <http://localhost:3000/health> checks PostgreSQL. Module routes sit under `/v1`.
- **Web:** <http://localhost:4200>. Sign-in starts at <http://localhost:4200/auth/login>.

A missing or invalid setting stops the API before it listens. The message starts with `Invalid environment settings:` and names the setting.
