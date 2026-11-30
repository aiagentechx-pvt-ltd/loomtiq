# inventory

Tier `core`. Postgres schema `inventory.*`. Nx tags: `tier:core`, `module:inventory`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/inventory`). Inventory keeps read-only `item_copy` / `item_variant_copy` rows filled by `applyItemChange` (the host registers it on master-data's listener). The master lives in `core/master-data`; this module never imports it.

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

| Term | Meaning |
| --- | --- |
| item copy | Inventory's local row for a master-data item, keyed by the master's id |
| listener | `applyItemChange`, run inside master-data's write before commit |
| backfill | Later job (INV-T11c) that pages master-data's feed into the copies |
| location | A branch-owned place where stock sits; `path` is codes from the root joined by `/` |
| location type | One of `locationTypes` (physical or virtual). At most one of each virtual type and `in_transit` per branch |
| checked id | A UUID naming another module's row; confirmed by the write path, not an FK |

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| An item is missing in inventory | The listener was not registered for the tenant, or the backfill has not run |
