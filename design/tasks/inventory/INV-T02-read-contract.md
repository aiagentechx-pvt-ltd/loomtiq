# INV-T02: The inventory read contract

| Field | Value |
| --- | --- |
| Area | `core/contracts/src/inventory-read.ts` (new), its export in `core/contracts/src/index.ts`, `core/contracts/tests/inventory-read.spec.ts` (new) |
| Goal | The zod schemas and types that the stock explorer (INV-02), the storekeeper home (INV-01) and the inventory read API share. Screens and backend build against them in parallel |
| Contract | This task **is** the contract. Shapes below, from [the inventory plan §4](README.md#4-the-read-contract-for-inv-01-and-inv-02) and [ADR-0011](../../decisions/0011-inventory-allocation-and-stock-segregation.md) |
| Generator | None |
| Copy this | `core/contracts/src/branch.ts` and `tests/branch.spec.ts` for style: named limits, named messages, zod schemas with inferred types. The decimal-string pattern in `core/contracts/src/reference.ts` (around line 399) |
| Depends on | Nothing |
| Size | Medium. About 300 lines including tests |

## The schemas

All quantities are `{ value, unit }`: `value` is a decimal string, never a JavaScript number (rule 3), with at most 20 integer digits and 6 decimals, and may be negative only where noted. `unit` is a unit code (letters and digits, 1–10 characters). Instants are ISO 8601 UTC strings; business dates are `YYYY-MM-DD` (rule 4). Ids are UUIDs.

| Schema | Fields |
| --- | --- |
| `quantitySchema` | `value` (decimal string, ≥ 0), `unit` |
| `signedQuantitySchema` | as above, may be negative (ledger lines) |
| `stockAttributeSchema` | `code`; `value` (string: decimals as decimal strings, dates as `YYYY-MM-DD`, booleans as `"true"`/`"false"`); `unit` (optional); `source`: `supplier` or `measured` |
| `stockLineSchema` | `stockKeyId`; `item {id, code, name}`; `variant {id, code, label} \| null`; `location {id, code, type, path}`; `status` (`available`, `quality_hold`, `blocked`, `damaged`); `statusReason \| null`; `stateKey` (string: a label key from the pack); `segment {id, code, kind} \| null`; `onHand` (quantity); `reserved` (quantity \| null); `availableToPromise` (quantity \| null); `lot {id, code, attributes[]} \| null`; `handlingUnit {id, code, typeKey, attributes[]} \| null`; `lastMovementAt` (instant) |
| `ledgerRowSchema` | `movementId`; `lineId`; `movementType`; `postedAt` (instant); `businessDate`; `from {locationId, code, status}`; `to {locationId, code, status}`; `quantity` (signed quantity, as entered); `baseQuantity` (signed quantity); `reasonCode \| null`; `sourceDocument {type, id, code} \| null`; `postedBy {id, name}`; `reversalOf \| null` |
| `stockStateLabelSchema` | `key`, `label`, `tone` (one of the UI kit's tone names: check `platform/ui`'s tones and copy the list), `order` (integer ≥ 0) |
| `stockSummaryRowSchema` | `stateKey`, `unit`, `quantity`, `stockLineCount` (integer ≥ 0) |
| `stockQuerySchema` | `search?`, `itemId?`, `variantId?`, `locationId?`, `status?`, `stateKey?`, `pageSize` (1–500, default 50), `pageToken?` |
| `ledgerQuerySchema` | exactly one of `stockKeyId` or `itemId`; `from?`, `to?` (business dates, `from` ≤ `to`); `movementType?`; `pageSize` (1–500, default 50); `pageToken?` |
| Page results | `stockPageSchema { rows: stockLine[], nextPageToken: string \| null }`, `ledgerPageSchema` the same with ledger rows, `stockSummarySchema { rows[] }`, `stockStateLabelsSchema { states[] }` |

Also export the endpoint paths as constants, for both sides to share: `GET /v1/inventory/stock-state-labels`, `/stock-summary`, `/stock`, `/stock/{stockKeyId}`, `/ledger`. Follow how other contract files name paths, if they do; if none do, export one `inventoryReadPaths` object.

## Acceptance criteria and checks

- **AC1** Quantities are exact.
  - **TC1** (unit) A quantity with a JavaScript number value is rejected; `"12.5"` with unit `MTR` is accepted; 7 decimals is rejected; a negative value is rejected by `quantitySchema` and accepted by `signedQuantitySchema`.
- **AC2** Paging is bounded.
  - **TC2** (unit) `pageSize` 501 is rejected; a missing `pageSize` becomes 50.
- **AC3** Missing data stays missing.
  - **TC3** (unit) A stock line with `reserved`, `availableToPromise`, `lot`, `handlingUnit`, `segment` and `statusReason` all null parses.
- **AC4** The ledger query asks one question.
  - **TC4** (unit) A ledger query with both `stockKeyId` and `itemId`, or neither, is rejected; `from` after `to` is rejected.
- **AC5** Attributes say where they came from.
  - **TC5** (unit) An attribute without `source` is rejected.
- **AC6** `core-contracts` lint, typecheck and test pass.

## Out of scope

Commands (INV-T05). Anything in `core/inventory`. The screens.
