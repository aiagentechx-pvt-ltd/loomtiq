# INV-M2-T08: Lot and attribute-value tables

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A lot of an item, and its typed attribute values with source and history, are stored and isolated by tenant. A stock key's lot is a real foreign key |
| Contract | None changed. Values follow `stockAttributeSchema` (decimal strings, `YYYY-MM-DD` dates, `"true"`/`"false"`) |
| Generator | **Yes:** `pnpm exec nx run core-inventory:db:generate -- --name lot_and_attribute_value`, then `pnpm exec nx run core-inventory:db:generate -- --custom --name lot_row_level_security_and_history` (row-level security for both tables and the append-only triggers) |
| Copy this | `infra/schema.ts` `itemVariantCopy` (composite foreign keys) and `stockKey`; `infra/migrations/0010_append_only_guard.sql` for the triggers; `design/tasks/inventory/INV-T12b-balance.md` for the test shape; `platform/testing/tests/integration/isolation.integration.spec.ts` `lotSubject` |
| Depends on | INV-M2-T07 |
| Size | Medium: about 300 lines, not counting generated files. **Stop rule: past 560, stop and tell the planner** |

**Design decisions** (ADR-0028 D2, D3)
1. **`inventory.lot`, tenant-owned.**
   - Columns: `standardColumns()`, `item_id`, `code`, `supplier_party_id` (checked id), `supplier_lot_code`, `manufacture_date`, `expiry_date`, `retest_date` (`date`, string mode).
   - Uniques: `(tenant_id, id)`, `(tenant_id, item_id, id)`, and `(tenant_id, item_id, supplier_party_id, code)` with NULLS NOT DISTINCT.
   - Foreign key `(tenant_id, item_id)` → `item_copy`.
   - Checks: code length 1–100; manufacture date not after expiry date.
2. **`inventory.attribute_value`, tenant-owned, append-only.**
   - Columns: `lot_id` (not null in this task; INV-M2-T10 adds `handling_unit_id` and the exactly-one check), `attribute_code`, `value_type` (check in the INV-M2-T05 list), `value_text`, `value_decimal` (`NUMERIC(20,6)`, string mode; a local column helper like `conversionFactorColumn`), `value_unit`, `value_date`, `value_bool`, `source` (check in `stockAttributeSources`), `reason_code`.
   - A check that exactly the column matching `value_type` is set (enumerated uses `value_text`).
   - Indexes: `(tenant_id, attribute_code, value_decimal)`, `(tenant_id, attribute_code, value_text)` (design §9, for allocation in M3), and `(tenant_id, lot_id)`.
3. **History.** List `attribute_value` in `infra/migration.json` `appendOnlyTables`, and add triggers reusing `inventory.reject_ledger_mutation()`. If the reviewer wants a message that doesn't say "ledger", add a second function in the same custom migration.
4. **Stock key.** Foreign key `(tenant_id, item_id, lot_id)` → `lot (tenant_id, item_id, id)`, so a key can't hold another item's lot.
5. **Repository `infra/lot-repository.ts`:**
   - `findOrCreateLot` (by item, supplier, code; insert on conflict do nothing, then read, like `internStockKey`);
   - `appendAttributeValues` (one insert for many);
   - `currentAttributesOfLots(tx, lotIds)` (one query; the latest per lot, code and source; measured before supplier).

**Files:**
- Change `infra/schema.ts`, `infra/migration.json` and `tests/policies.spec.ts`; add the two generated migrations and `meta/`.
- Create `infra/lot-repository.ts` and `tests/integration/lot.integration.spec.ts`.
- Change `README.md` (glossary: lot, supplier lot code, attribute value, measured versus supplier, and how inventory's lot differs from quality's inspection lot, M2-Q13) and `AGENTS.md` (lot ids are now foreign keys; attribute values are append-only).

**Acceptance criteria and tests** (`INV-M2-T08 TC<n>`)
- **AC1** *Given* a lot code, *when* `findOrCreateLot` runs twice for the same item and supplier, *then* one lot exists. The same code for another supplier is another lot.
  - **TC1** (integration) As stated, including a null supplier twice.
- **AC2** *Given* attribute values, *when* a measured value follows a supplier value, *then* both are stored and the current value is the measured one.
  - **TC2** (integration) As stated; read many lots with one statement.
- **AC3** *Given* the database, *when* a row has two value columns, a value type outside the list, or manufacture after expiry, *then* it is refused (`23514`).
  - **TC3** (integration) As stated.
- **AC4** *Given* an attribute value, *when* someone updates or deletes it, *then* it is refused (`55000` or the missing grant).
  - **TC4** (integration) As stated.
- **AC5** *Given* a stock key, *when* it names a lot of another item, *then* it is refused (`23503`).
  - **TC5** (integration) As stated.
- **AC6** *Given* two tenants, *when* one reads or writes the other's lots or values, *then* the database stops it (rule 1).
  - **TC6** (integration) `defineTenantIsolation` for `lot` and for `attribute_value` (ownership tenant). The value subject is append-only: its update case expects refusal. Copy the ledger tables' subject.
  - **TC7** (unit) `tests/policies.spec.ts` finds both tenant blocks.
- **AC7** Checks
  - **TC8** (manual) M1 README §3 checks plus `pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`; both tables listed as forced.

**Out of scope:** posting with lots (INV-M2-T09); handling units (INV-M2-T10); `lot_link` (replaced by INV-M2-T15, ADR-0028 D8).
