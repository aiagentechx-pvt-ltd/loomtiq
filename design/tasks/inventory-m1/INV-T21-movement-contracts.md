# INV-T21: Command contracts for the M1 movements

| Field | Value |
| --- | --- |
| Module | `core/contracts` only (`src/inventory-commands.ts`) |
| Goal | Every M1 movement has a zod command, a result and a path, so inventory, the screens and an outside floor system share one shape |
| Contract | This task **is** the contract change. **Approved by the owner on 2 Dec 2026**, with M1-Q1 answered **(a)**: `openingBalanceCommandSchema` lines carry an optional `unitCost` |
| Generator | None |
| Copy this | `receiveCommandSchema`, `putAwayCommandSchema`, `adjustCommandSchema`, `receiveResultSchema` and `inventoryMovementPaths` in the same file |
| Depends on | Nothing |
| Size | Small to medium: about 180 lines. **Stop rule: past 300, stop and tell the planner** |

**Design decisions**
1. **Source document.** A shared `sourceDocumentSchema = z.object({ type: code, id: id.nullable(), code: reference })`, reused by `receiveCommandSchema` with no change to its shape. A floor system puts its job, cut order or dispatch number in `code`.
2. **Moving existing stock.** `stockLineSchema = { stockKeyId, quantity: positiveQuantity }`. `placeStockLineSchema` (with `toLocationId`) stays as it is.
3. **New commands.** Each one spreads `commandEnvelope`.

   | Command | Fields | Notes |
   | --- | --- | --- |
   | `issueToProductionCommandSchema` | `sourceDocument` (nullable, default null), `lines: placeStockLine` | The target is a `production` location; the server checks it |
   | `returnFromProductionCommandSchema` | `sourceDocument` (nullable), `lines: placeStockLine` | Leftovers and end-bits back, by measured quantity |
   | `generalIssueCommandSchema` | `reasonCode`, `lines: stockLine` | To a cost centre, without a job; the reason names why |
   | `shipCommandSchema` | `sourceDocument` (**required**), `lines: stockLine` | The dispatch or delivery note |
   | `scrapCommandSchema` | `reasonCode`, `lines: stockLine` | |
   | `openingBalanceCommandSchema` | `lines: { itemId, variantId: id.nullable(), quantity: positiveQuantity, toLocationId, status: z.enum(['available', 'quality_hold']).default('available') }` | Also `unitCost: <money schema>.optional()` (M1-Q1 answered (a)). Use the money shape that `money.ts` defines (a decimal string with its currency, rule 3). If `money.ts` has no exported schema you can use, stop and ask |
   | `productionReportCommandSchema` | `sourceDocument` (**required**), `consumed: z.array(stockLine)`, `produced: z.array({ itemId, variantId: id.nullable(), quantity: positiveQuantity, toLocationId, status: z.enum(['available', 'quality_hold']) })` | **Refine:** at least one line in total, and at most `linesMax` across both arrays. A report with only consumption, or only output, is allowed |
   | `reverseCommandSchema` | `movementId: id`, `reasonCode` | No lines: the server mirrors the original |
4. **Results.**
   - `placeResultSchema = movementResultSchema.extend({ lines: z.array({ lineId, fromStockKeyId, toStockKeyId }) })` for put-away, transfer, issue to production and return from production. **Put-away and transfer change from `movementResultSchema` to this.** Nothing serves them yet, so nothing breaks.
   - `productionResultSchema = movementResultSchema.extend({ consumed: [{ lineId, fromStockKeyId }], produced: [{ lineId, itemId, toStockKeyId }] })`. A floor system needs the new key ids to consume the output at the next step without a lookup.
   - Scrap, general issue, ship, adjustment, opening balance and reversal return `movementResultSchema`. Opening balance returns `receiveResultSchema`, because it creates keys as a receipt does.
5. **Paths.** Add to `inventoryMovementPaths`:
   - `issueToProduction: '/v1/inventory/movements/issue-to-production'`
   - `returnFromProduction: '…/return-from-production'`
   - `generalIssue: '…/general-issue'`
   - `ship: '…/ship'`
   - `scrap: '…/scrap'`
   - `openingBalance: '…/opening-balance'`
   - `productionReport: '…/production-report'`
   - `reversal: '…/reversal'`
6. **Error.** Add `reversalNotAllowed: { code: 'reversal_not_allowed', message: 'This movement cannot be reversed here.' }` to `inventoryCommandErrors` (INV-T27).
7. **Types.** Export an inferred type for every new schema. No other file changes.

**Files:** change `core/contracts/src/inventory-commands.ts`, and `core/contracts/src/index.ts` if it lists exports by name. Add `core/contracts/tests/inventory-m1-commands.spec.ts`, or the folder that `inventory-commands`' existing spec uses.

**Acceptance criteria and tests** (`INV-T21 TC<n>`, all unit)
- **TC1** Each new command parses a valid example and refuses:
  - a missing `commandId`;
  - a quantity of zero;
  - a quantity given as a number;
  - more than `linesMax` lines.
- **TC2** `shipCommandSchema` and `productionReportCommandSchema` refuse a null `sourceDocument`. `issueToProductionCommandSchema` accepts null.
- **TC3** `productionReportCommandSchema` refuses empty `consumed` and empty `produced` together, and accepts either one alone.
- **TC4** `placeResultSchema` and `productionResultSchema` parse example results. `receiveCommandSchema` parses exactly what it did before; its existing tests still pass unchanged.
- **TC5** Every path in `inventoryMovementPaths` is unique and starts with `/v1/inventory/movements/`.
- **TC6** (manual) `pnpm exec nx run contracts:lint`, `:typecheck` and `:test` (check the project name); `pnpm readability:knip-jscpd`; `node tools/readability/check-baselines.mjs`.

**Out of scope:** any inventory code, HTTP, lots, handling units, reservations, transfers between branches.
