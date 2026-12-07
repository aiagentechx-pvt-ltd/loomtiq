# gate

Tier `core`. Postgres schema `gate.*`. Nx tags: `tier:core`, `module:gate`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/gate`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

| Term | Meaning |
| --- | --- |
| Gate visit | One vehicle's stay at the gate, from gate-in to gate-out. |
| Gate-in | The moment the gate records a vehicle arriving. Needs `gate.visit.save`. |
| Gate-out | The moment the gate records the vehicle leaving. Needs `gate.visit.edit`. |
| On site | A gate visit that has a gate-in and no gate-out yet. |

Permission keys: `gate.visit.view`, `gate.visit.save`, `gate.visit.edit`.
