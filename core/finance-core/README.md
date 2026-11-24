# finance-core

Tier `core`. Postgres schema `finance_core.*`. Nx tags: `product:loomtiq`, `module:finance-core`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/finance-core`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.
