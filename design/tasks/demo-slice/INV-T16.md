# INV-T16: Inventory reads: stock, stock summary, state labels, ledger, locations

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | The stock explorer and the storekeeper home read the real ledger and balances: stock lines with their state label, the summary per state and unit, the ledger rows, the state labels, and the list of locations the receiving screen needs |
| Contract | `inventory-read.ts` merged (`stockPageSchema`, `stockLineSchema`, `ledgerPageSchema`, `stockSummarySchema`, `stockStateLabelsSchema`, `stockQuerySchema`, `ledgerQuerySchema`, `stockSummaryQuerySchema`), and `locationListSchema` (DEMO-C1). Inventory task README 4 (`design/tasks/inventory/README.md`) says what each query serves |
| Generator | None. No table change |
| Copy this | `core/inventory/infra/balance-repository.ts` (`readBalances`: one query for many ids); `core/master-data/application/deps.ts` (`readInTenant`, `parseQuery`) but read in a **branch** scope with `withScopedTransaction(db, auth, resolver, run)` from `@loomtiq/tenancy`; `core/inventory/ui/memory-inventory-read-api.ts` for what each result looks like; `core/inventory/domain/stock-state.ts` (`classifyStockState`) |
| Depends on | INV-T15 merged (INV-T13's tables are enough for the schema; the tests need posted stock) |
| Size | Medium to large: about 500 lines of source. **Stop rule: if it passes 560, stop and tell the planner.** The split point is the ledger read (moves to its own task) |

**Design decisions**
1. **Reader.** `InventoryReader { db, auth, resolver }` plus `InventoryReadPorts { unitCodes, stockStates }` in `application/read-deps.ts`. `stockStates()` returns `{ labels: StockStateLabel[], rules: StockStateRule[] }`, already resolved to text by the host from the pack (INV-T08 says the host reads the pack). The module never reads pack files.
2. **Functions**, all returning the contract's types and parsed with the contract schema at the end: `readStockStateLabels`, `readStockSummary`, `readStock`, `readStockLine`, `readLedger`, `readLocations`, and `readLocationsByIds(tx, ids)` (one query; used by purchasing's port).
3. **Stock lines** are stock keys in physical locations with a balance above zero. A key with zero on hand is hidden (the ledger still shows it). Each line: item `{id, code, name}` from the copy, location `{id, code, type, path}`, status, reason, state key from `classifyStockState`, `onHand` (sum of stripes with the base unit code from the port), `reserved` null, `availableToPromise` equal to on hand only for status `available` (else null), `variant` null, `segment` null, `lot` null, `handlingUnit` null, `lastMovementAt` (the latest `posted_at` of a line touching the key, from one aggregate over the page's ids).
4. **Paging:** keyed by stock key id (ascending), cursor `pageToken` = base64 of the last id. No `OFFSET`.
5. **Filters** `search` (item code or name, case-insensitive contains), `itemId`, `variantId`, `locationId`, `status`. **`stateKey`:** one query reads the candidate keys (id, location type, status, reason; no joins), classifies them in TypeScript, then the page ids are chosen and loaded by a second query. A scale note goes in the README: this is fine for the demo; a stored state is a later task.
6. **Summary:** one query groups by location type, status, reason and base unit id (sums and counts), then TypeScript classifies and merges by `(stateKey, unit)`. Quantities of different units are never added (contract).
7. **Ledger:** by `stockKeyId` (lines whose from or to key is it) or `itemId` (via the keys), optional `from`/`to` business dates and `movementType`, ordered by `posted_at` descending then line id, cursor = base64 JSON of both. Each row: `from` and `to` `{locationId, code, status}`, `quantity` (as entered, positive), `baseQuantity` (positive, base unit code from the port), `reasonCode`, `sourceDocument` (null when the movement has no source id), `postedBy {id: createdBy, name: posted_by_name}`, `reversalOf` null. Direction is read from `from` and `to`.
8. **Locations:** active locations of the branch, filter `type`, ordered by path. Virtual locations are included only when asked by type.
9. Permission checks stay in the controller (INV-T17). These functions read in the caller's scope; the row-level policy is the defence.
10. No raw SQL. Group and sum with the query builder (`sql<string>` fragments as `readBalances` does).

**Files:** Create `application/read-deps.ts`, `application/read-stock.ts`, `application/read-summary.ts`, `application/read-ledger.ts`, `application/read-locations.ts`, `application/read-labels.ts`, `infra/stock-queries.ts`, `domain/page-cursor.ts`, `tests/page-cursor.spec.ts`, `tests/integration/stock-read.integration.spec.ts`, `tests/integration/ledger-read.integration.spec.ts`. Change `index.ts`, `README.md` (glossary: stock line, state, ledger row; troubleshooting rows "a stock line is missing" (zero on hand or another branch) and "a state shows as unclassified"), `AGENTS.md`. Don't touch the schema, any migration or `core/inventory/ui`.

**Acceptance criteria and tests** (`INV-T16 TC<n>`; stock is created by calling the posting commands in the setup)
- **AC1** *Given* posted stock, *when* the stock is read, *then* each line has its quantity, unit and state.
  - **TC1** (integration) Two receipts and a release: lines list the available key and the remaining hold key with exact quantities and unit codes; the supplier key and zero keys are absent; `reserved` is null; `availableToPromise` is set only on the available line.
  - **TC2** (integration) The state keys follow the pack rules given by the port (`qc_pending` for hold + `awaiting_qc`).
  - **TC3** (integration) Filters: by status, location, item and search text; the `stateKey` filter returns only that state and still pages correctly (page size 1 walks all matching lines once).
- **AC2** *Given* a cursor, *when* the next page is read, *then* no line repeats or is missed.
  - **TC4** (integration) Page size 2 over five lines gives 2, 2, 1 lines, and the next token is null on the last page.
  - **TC5** (unit) The cursor encodes and decodes; a tampered token is refused (`WRITE-001`, field `pageToken`).
- **AC3** *Given* units, *when* the summary is read, *then* it is per state and per unit.
  - **TC6** (integration) Kilograms and pieces in the same state give two rows; counts are of stock lines; `locationId` limits it.
- **AC4** *Given* movements, *when* the ledger is read, *then* each row names its places and quantities.
  - **TC7** (integration) By stock key: the receipt row (from the supplier place to the receiving place) and the release row appear, newest first, with `postedBy.name`, the source document, and the base quantity in the item's base unit.
  - **TC8** (integration) By item with a date range and a movement type; both a key and an item together, or neither, is refused by the contract.
- **AC5** *Given* labels and locations, *when* they are read, *then* the host's labels and the branch's locations come back.
  - **TC9** (integration) `readStockStateLabels` returns the port's labels sorted by `order`. `readLocations` returns only active locations of the branch, filtered by type, ordered by path; `readLocationsByIds` returns them in one query.
- **AC6** *Given* two branches, *when* one reads, *then* it sees only its own stock.
  - **TC10** (integration) A branch user sees no stock, ledger rows or locations of the other branch of the same tenant, nor of the other tenant.
- **AC7** Checks.
  - **TC11** (manual) The same commands as INV-T14 TC14 for `core-inventory`.

**Do (in order):** 1. Confirm INV-T15 is merged. 2. Failing TC5, then the integration cases. 3. Queries, functions. 4. TC11, README, AGENTS.

**Out of scope:** HTTP (INV-T17). Lots, handling units, segments, reservations. A stored state per stock line. Valuation. The movement hub. A write of any kind.
