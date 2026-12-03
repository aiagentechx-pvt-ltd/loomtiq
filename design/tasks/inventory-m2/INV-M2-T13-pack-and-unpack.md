# INV-M2-T13: Pack and unpack

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Stock in a place is put into a handling unit (new or existing) or taken out of one, as a movement in the same place and status (design §6.11 `pack` / `unpack`, ADR-0028 D7) |
| Contract | INV-M2-T03 `packCommandSchema`, `unpackCommandSchema`, `packResultSchema`, `placeResultSchema`, `handlingUnitNotHere` |
| Generator | **Yes:** add `pack` and `unpack` to `coreMovementTypes`, then `pnpm exec nx run core-inventory:db:generate -- --name m2_pack_types` (`movement_type_chk` is built from the list; `db:migrate:check` does **not** catch this drift, M1 README §3) |
| Copy this | `application/post-status-change.ts` (same place, a changed dimension, `moveBalances`); `application/move-stock.ts`; INV-M2-T11's handling-unit creation |
| Depends on | INV-M2-T12, INV-M2-T03 |
| Size | Medium: about 360 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Types:**
   - `pack`: routes physical → the same physical types, `location: 'kept'`, `status: 'kept'`, all statuses, no reason or source document, reversible, permission `inventory.pack.save`;
   - `unpack`: the same, with `inventory.unpack.save`.
   - Add both permissions.
2. **Pack:**
   - each line's key (with no handling unit, or with another one) moves to the same dimensions with the target unit;
   - a `new` target is created as in INV-M2-T11;
   - an `existing` non-empty target must sit in the same place as each line, else `handlingUnitNotHere` on `lines.<n>.stockKeyId`;
   - `maxContentKeys` is enforced.
3. **Unpack:** each line's key must have a handling unit; it moves to the same dimensions with none.
4. Balances in stock key order through `moveBalances`. Reversal mirrors pack and unpack with no change (INV-T27 checks against the original type).

**Files:**
- Change `domain/movement-type.ts`, `domain/permissions.ts`, `tests/movement-type.spec.ts`, `tests/permissions.spec.ts`, `infra/schema.ts` (no edit if the check reads the list, but regenerate) and add the generated migration and `meta/`.
- Create `application/post-pack.ts`, `application/pack-stock.ts` and `tests/integration/pack.integration.spec.ts`.
- Change `index.ts`, `README.md` (glossary: pack, unpack) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T13 TC<n>`)
- **AC1** *Given* two loose keys in a storage place, *when* they are packed into a new carton, *then* one `pack` movement with two lines moves them onto keys with the carton, and balances net to zero per item.
  - **TC1** (integration) As stated.
- **AC2** *Given* a carton in place A, *when* stock in place B is packed into it, *then* `handling_unit_not_here`.
  - **TC2** (integration) As stated.
- **AC3** *Given* packed stock, *when* it is unpacked, *then* keys without a handling unit get the stock back.
  - **TC3** (integration) As stated; reversing the pack also restores it.
- **AC4** *Given* the database, *when* a `pack` movement is inserted, *then* `movement_type_chk` accepts it.
  - **TC4** (integration) As stated, proving the migration.
  - **TC5** (unit) The registry lists both types with their permissions.
- **AC5** Branch test and replay test.
  - **TC6** (integration) As in M1 README §3.
- **AC6** Checks
  - **TC7** (manual) M1 README §3 checks plus `pnpm db:migrate && pnpm db:migrate:check`.

**Out of scope:** moving whole units (INV-M2-T14); nesting (INV-M2-T14); prepack templates.
