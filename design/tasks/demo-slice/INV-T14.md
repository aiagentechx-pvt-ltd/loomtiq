# INV-T14: Posting for a receipt, and the `ReceiveStock` command

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | `ReceiveStock` posts a receipt for real: stock arrives from the `supplier` virtual location into a physical location, with a stock key per line, a balance increase, a movement and its lines, all in one transaction, once per command id. The status comes from the item's tracking policy: `quality_hold` with reason `awaiting_qc` when inspection is required, `available` otherwise |
| Contract | DEMO-C1 merged: `receiveCommandSchema`, `receiveResultSchema`, `inventoryMovementPaths.receipt`, `inventoryCommandErrors`. Design 6.3, 6.11, 6.13, 8 |
| Generator | None. No table change |
| Copy this | `core/inventory/domain/movement-type.ts` (`checkMovementLine`, `coreMovementTypes`) and `base-quantity.ts` (`toBaseQuantity`); `core/inventory/infra/stock-key-repository.ts` (`internStockKey`); `core/master-data/application/item.ts` for a command that throws `invalid(field, message)`; `platform/write/tests/integration/command-nested.integration.spec.ts` for how a command is run in a test; `platform/db/src/*.sql-escape.ts` for the shape of a reviewed raw-SQL file |
| Depends on | INV-T13, DEMO-C1 merged |
| Size | Medium to large: about 470 lines of source. **Stop rule: if it passes 550, stop and tell the planner.** The split point is the command file versus the posting service; the command file stays here |

**Design decisions**
1. **Ports, not imports.** `InventoryPorts` (`application/ports.ts`) is one member for now: `unitCodes(tx, unitIds): Promise<ReadonlyMap<string, string>>`. The host wires it to `readUnitCodes` of `@loomtiq/reference` (REF-T01). Tests pass a fake map. Inventory does not import `@loomtiq/reference` here.
2. **The command.** `receiveStockCommand({ branchId, ports })` in `application/receive-stock.ts` returns a `CommandDefinition`: module `inventory`, name `receive_stock`, permission `{ kind: 'catalogue', key: 'inventory.receipt.save' }` (the key in `coreMovementTypes`), `schema: receiveCommandSchema`, `commandId: (input) => input.commandId`, `resultSchema: receiveResultSchema`. Export the factory and `InventoryPorts` from `index.ts`.
3. **Permission definition.** `domain/permissions.ts` defines `receiptSave` (module `inventory`, menu `receipt`, action `save`, group `transaction`) and the exported `permissions` array with it. INV-T15 and T16 add more. Copy `core/master-data/domain/permissions.ts`. Export `permissions` from `index.ts`.
4. **Branch.** The command refuses (`WRITE-001`, field `branch`) when `branchId` is not in `session.scope.branchIds`.
5. **Steps for each line** (in `application/post-receipt.ts`):
   1. Load the item copy (active) and the target location (`findLocation`: same branch, active). A missing or inactive one is refused with its field and value.
   2. `lot` or `handlingUnit` present: refuse with `notSupportedYet`. A non-null `variantId` for a variant with no copy is refused by the stock key's foreign key; do not add a check.
   3. Status and reason from `findInspectionRequired(tx, itemId)` (new, in `infra/tracking-policy-repository.ts`): true gives `quality_hold` / `awaiting_qc`, false (or no row) gives `available` / null. The pure mapping is `domain/receipt-status.ts`.
   4. `ensureVirtualLocation(tx, stamp, branchId, 'supplier')` (new, in `infra/location-repository.ts`): insert with `onConflictDoNothing` on the partial index `location_one_per_branch_type_uidx`, then select. Code `supplier`, name `Supplier`, path `supplier`.
   5. `checkMovementLine(receiptType, line)` where the from end is the supplier location with the same status as the to end (the receipt type keeps the status), and `sourceDocumentType` is the command's source type or null. Any problem refuses with `routeNotAllowed` or the problem name and its value.
   6. `toBaseQuantity(entered, { baseUnit: <code via the port>, conversions: [], roundMode })`. A `RangeError` is refused as `unitNotConvertible`. Item-specific conversions are outside the slice.
   7. `internStockKey` for the to end and the from end (own owner kind, lot, serial, handling unit and segment null).
6. **Balances.** Sort the to keys by id (rule: fixed order). Call `increaseBalance` from the new `infra/posting.sql-escape.ts` (one statement; see section 4 for the exact text). The supplier key has no balance.
7. **Ledger.** `infra/ledger-repository.ts`: `insertMovement`, `insertMovementLines` (query builder, `stampInsert`). `posted_by_name` is `session.actor.label`; `posted_at` is `session.stamp.at`; `business_date` is the command's.
8. **Result.** `{ commandId, movementId, lineIds, lines }` in command order. Parse it with `receiveResultSchema` before returning.
9. **Audit.** One audited row for the movement (`entity: 'movement'`, action `insert`, fields: movement type, line count, source document code).
10. **Idempotency** comes from `executeCommand`. Do nothing extra.

**Files:** Create `application/ports.ts`, `application/post-receipt.ts`, `application/receive-stock.ts`, `domain/receipt-status.ts`, `domain/permissions.ts`, `infra/posting.sql-escape.ts`, `infra/ledger-repository.ts`, `infra/tracking-policy-repository.ts`, `tests/receipt-status.spec.ts`, `tests/permissions.spec.ts`, `tests/integration/receive-stock.integration.spec.ts`. Change `infra/location-repository.ts`, `domain/index.ts`, `index.ts`, `README.md` (glossary: receipt, supplier location, status from policy; troubleshooting rows "receipt refused: unit_not_convertible" and "no stock shows after a receipt"), `AGENTS.md` (only the posting path writes balances and movements; ports are wired by the host). Don't touch `infra/schema.ts`, any migration, `project.json`, `core/contracts`, any other module.

**Acceptance criteria and tests** (`INV-T14 TC<n>`)
- **AC1** *Given* a receipt of an item that needs no inspection, *when* it is run, *then* stock is available in the target location.
  - **TC1** (integration) 10 `PCS` into a receiving location: one movement (type `receipt`, the command's business date, source document), one line from the supplier key to the new stock key, status `available`, reason null, balance 10 at the to key, no balance row at the supplier key, one supplier location created.
  - **TC2** (integration) A second receipt reuses the supplier location (still one) and the same stock key; the balance is the sum, exact (`0.1` plus `0.2` gives `0.3`).
- **AC2** *Given* an item that needs inspection, *when* it is received, *then* the stock is on hold.
  - **TC3** (integration) With the policy true, the to key is `quality_hold` / `awaiting_qc` and so is the supplier key; the result line says the same.
  - **TC4** (unit) `domain/receipt-status.ts` maps true, false and "no policy" correctly.
- **AC3** *Given* the result, *when* it is read, *then* it names each stock key in order.
  - **TC5** (integration) Two lines for two items: `lines[0].toStockKeyId` is item 1's key, `lines[1]` item 2's; `lineIds` match the stored lines' ids and numbers.
- **AC4** *Given* a quantity in another unit, *when* it is received, *then* the base unit is stored.
  - **TC6** (integration) 2 `KG` for an item with base unit `G`: balance `2000`, the line stores quantity `2` `KG`, tier `standard`, factor `1000`.
  - **TC7** (integration) `PCS` for an item whose base unit is `KG` is refused with `unit_not_convertible`; nothing is stored.
- **AC5** *Given* bad input, *when* a receipt runs, *then* nothing is stored.
  - **TC8** (integration) Each is refused with its field and value, and leaves no row: a missing location; a location of another branch; an inactive item; a `production` target (route not allowed); a lot present (`not_supported_yet`); a branch outside the scope.
  - **TC9** (integration) A second line that fails rolls the first line's balance back (atomic).
- **AC6** *Given* a retry, *when* the same command runs again, *then* it posts once.
  - **TC10** (integration) The same body and command id returns the same result and leaves one movement; a changed body fails with `idempotency_conflict`.
- **AC7** *Given* the permission, *when* a caller lacks it, *then* the receipt is refused.
  - **TC11** (integration) A caller without `inventory.receipt.save` gets `AUTH-005`; nothing is stored.
  - **TC12** (unit) The `receiptSave` key equals the `permissionKey` of the `receipt` movement type in `coreMovementTypes`.
- **AC8** *Given* the raw-SQL file, *when* the CTO office reviews it, *then* it holds only what section 4 lists.
  - **TC13** (manual) `infra/posting.sql-escape.ts` holds only the increase statement (statement 1 of section 4). Every value is a bound parameter. The file's top comment says why each statement is raw.
- **AC9** Checks.
  - **TC14** (manual) `pnpm exec nx run core-inventory:lint`, `:typecheck`, `:test`; `pnpm exec nx run core-inventory:integration-test --skip-nx-cache`; clean build of `core-inventory` (dist of itself and its build `dependsOn`); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd` (if it reports `ensureVirtualLocation` or any function unused, stop and tell the planner); the inventory word check.

**Do (in order):** 1. Confirm INV-T13 and DEMO-C1 are merged. 2. Failing TC4, TC12, then TC1 to TC11. 3. Domain files, repositories, the SQL file, `post-receipt.ts`, the command. 4. TC13, TC14, README, AGENTS.

**Out of scope:** ChangeStatus, tracking policy command and location command (INV-T15). Reads (INV-T16). HTTP (INV-T17). Lots, handling units, serials, item-specific conversions, negative stock, reversals, put-away, valuation. Any wiring of `unitCodes` (HOST-1).
