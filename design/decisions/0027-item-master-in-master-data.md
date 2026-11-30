# ADR-0027: The item master lives in `core/master-data`; modules keep read-only copies

| | |
| --- | --- |
| Status | Accepted by the owner and the CTO office, 30 Nov 2026 (D33) |
| Amends | [inventory-design.md](../inventory-design.md) §9 and the [inventory plan](../tasks/inventory/README.md) §6, which put `item` and `item_variant` in `core/inventory` |
| Builds on | [ADR-0016](0016-foreign-keys-and-module-boundaries.md) as amended (checked IDs across modules), [ADR-0019](0019-plan-entitlements.md) (plan entitlements), [ADR-0025](0025-purchasing-and-goods-receipt.md), [ADR-0026](0026-quality-and-inspection.md) |

## Context

The owner wants modules sold separately. A tenant may buy quality and inspection without inventory (ADR-0026). Purchasing, quality and inventory all need items. If the item master lived in `core/inventory`, as inventory-design §9 says, a quality-only tenant would need inventory too. The [platform plan](../platform-plan.md) already puts items in master data for Phase 2.

The owner asked whether reading items from another module costs more. A read by ID through `core/master-data`'s `index.ts` is one indexed query in the same database, and a list of IDs is one query (R23). That cost is small. What a separate module can't do is join items into its own SQL: sorting the stock explorer by item name, searching it, and paging it. The posting path also needs each item's base unit, decimals and rounding rule on every line.

## Decision

1. **`core/master-data` owns items and variants:** `item` (code, name, base unit, base decimals, rounding rule, active) and `item_variant` (code, label, SKU, GTIN, active). It owns their write path, their screens and their import. Every product includes master data.
2. **What stays with the module that uses it.** Inventory's tracking policy (lots, serials, handling units, negative stock) is inventory data, keyed by the item's ID. Quality's standards are quality data. Each module stores the item's ID as a checked ID (ADR-0016 as amended).
3. **A module may keep a read-only copy** of the item fields it needs, in its own schema: for example `inventory.item_copy` and `inventory.item_variant_copy`. A copy holds only fields master data owns. Nothing else writes it, and it is never edited by hand.
4. **How a copy stays current.** No outbox exists yet, so master data calls an "item changed" listener port, in the same transaction as its own write. A module registers a listener through master data's `index.ts`, and the host app wires it, so master data never imports the module. The listener upserts the copy, through the module's own `infra/` (rule 2). A rename is then visible everywhere at commit, and a failed copy rolls the master write back.
5. **Switching a module on later.** When a tenant gains a module, a job fills that module's copy from master data before the module's screens open.
6. **When an outbox exists** (ADR-0012), the listeners may move to events. The copy tables and their shape don't change.

## Consequences

- **Inventory's INV-T11 changes.** Master data gets the item and variant tables, their commands and the listener port (a new task, MD-T01). Inventory gets its copy tables and its listener (INV-T11). Locations stay in inventory (INV-T11b).
- **Joins stay inside a module.** Inventory's stock key has a composite foreign key to `item_copy` and `item_variant_copy`, which are in its own schema. Its stock queries join the copy, not master data.
- **Writes to items get slower** as modules are added: one upsert per module that holds a copy. Item writes are rare next to stock postings, so this is acceptable.
- **Purchasing and quality** read items through master data's `index.ts` until a measured need justifies a copy.

## Alternatives considered

- **Keep items in inventory.** Rejected: selling quality or purchasing alone would ship inventory's tables and write path to tenants who don't buy it.
- **Items in master data, no copies.** Rejected for inventory. Search, sort and paging over stock need the item's name and code in the same query.
- **A shared schema that every module may join.** Rejected: it breaks module boundaries (rule 6) and the "only a module's `infra/` writes its tables" rule.
