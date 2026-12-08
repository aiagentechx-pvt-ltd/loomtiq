# master-data

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `master_data` is configured in `infra/`. Add tables with a reviewed migration.

Only `infra/` writes the `item` and `item_variant` tables. The item write path (`createItem` / `updateItem`) is the only writer of `master_data.item`; the variant write path is the only writer of `master_data.item_variant`. Ids of other modules (`base_unit_id` → `reference.unit_of_measure`) are checked by the write path, not foreign keys. Other modules read through `index.ts` (including the feed) or keep a copy fed by the host-wired listener port.

Only the party write path (`createParty`) writes `master_data.party`; its repository has no delete. `readPartiesByIds`, `readItemsByIds`, `readPartiesByCodes` and `readItemsByCodes` are the lookups other modules use, through `index.ts`. Code lookups ignore case and share the id limit.
