# quality

Tier `core`. Postgres schema `quality.*`. Nx tags: `tier:core`, `module:quality`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/quality`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

- **Inspection request:** a request to inspect one lot of an item, from a supplier or made by hand. It moves through states: requested, ready, in progress, awaiting decision, decided or cancelled. A request with no standard yet shows as "No standard" and is never hidden.
- **Standard:** the named, versioned set of checks an item is inspected against.
- **Characteristic:** one thing a standard checks, such as a length or a count of defects.
- **Sampling plan:** how many units of a lot are inspected.
- **Sample unit:** one drum, box, pallet or piece taken for inspection.
- **Verdict:** the result of the checks for a lot: pass or fail.
- **Concession:** a decision to use material that failed its standard, which needs a second person's approval.

## Troubleshooting

