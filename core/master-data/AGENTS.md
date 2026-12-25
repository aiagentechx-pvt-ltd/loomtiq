# master-data

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `master_data` is configured in `infra/`. Add tables with a reviewed migration.

Only `infra/` writes the `item` and `item_variant` tables. The item write path (`createItem` / `updateItem`) is the only writer of `master_data.item`; the variant write path is the only writer of `master_data.item_variant`. Ids of other modules (`base_unit_id` → `reference.unit_of_measure`) are checked by the write path, not foreign keys. Other modules read through `index.ts` (including the feed) or keep a copy fed by the host-wired listener port.

Only the party write path (`createParty`) writes `master_data.party`; its repository has no delete. `readPartiesByIds`, `readItemsByIds`, `readPartiesByCodes`, `readItemsByCodes`, `readItemDetails` and `readVariantDetails` are the lookups other modules use, through `index.ts`. Code lookups ignore case and share the id limit.

Item and variant attributes and item classes come only from the pack topics `attribute-definitions` and `item-classes` (`domain/pack.ts`, ADR-0036); never write one in code or tests of this module except as a neutral sample (`attr_a`, `class_a`). `checkMasterDataPack` is the cross-topic check, and the host runs it; master data never opens a pack file. Only `infra/attribute-value-repository.ts` writes `attribute_value`, through the item and variant write paths, and it only adds rows: the application role may insert, never update or delete. Lot and handling-unit attribute definitions stay with inventory, and one pack never defines the same code in both modules' topics.

What a class requires is decided only by `missingRequired` (`domain/required-attributes.ts`). An item save runs it when it sets or changes the class or sends an attribute value; a variant save when it adds the variant, makes it active, or sends a value for an active one. It never runs for a rename, for deactivating, or for an item's active flag: a pack that adds a requirement must not strand the items and variants that lack it.
