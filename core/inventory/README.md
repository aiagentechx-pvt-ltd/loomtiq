# inventory

Tier `core`. Postgres schema `inventory.*`. Nx tags: `tier:core`, `module:inventory`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.


Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.
