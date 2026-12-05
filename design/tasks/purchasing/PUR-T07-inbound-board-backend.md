# PUR-T07: The inbound board backend serves stages, search, arrival windows, the new row fields and the tile counts

Drafted by the planner's assistant (4 Dec 2026). **Status: ready; the owner approved the contract (PUR-T00c) on 4 Dec 2026. Same pull request as [PUR-T00c](PUR-T00c-inbound-board-and-summary-contract.md): this is the second commit, so no placeholder value ever ships. Never fake a value.**

Plain words: PUR-T00c (the contract, first commit) says what the inbound board read returns and what the new tile read returns. This task makes the server really compute it: the several-stage filter, the search, the arrival windows ("today", "next 7 days", "overdue") from the branch's business date, the purchase order numbers, the package counts, the time receiving started, the late flag, and the tile counts. Until this commit the server's board read fails its own contract, which is why the two commits merge together.

| Field      | Value                                                                                                                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Module     | `core/purchasing` (`application/`, `infra/`, `api/`). Allowed paths outside it: `products/loomtiq/apps/api/src/app.module.ts` (the one place that wires the module's ports, as for `businessDateOf` at line 255 and the supplier lookup; a shared hotspot, change only the lines this task needs) |
| Goal       | `GET /v1/purchasing/inbound-board` answers the extended query with the extended row, and `GET /v1/purchasing/inbound-board/summary` answers the tile counts, both from real data, permission-checked and scoped to the caller's branches                                                          |
| Contract   | PUR-T00c (first commit of this pull request): `inboundBoardQuerySchema`, `inboundBoardRowSchema`, `inboundSummarySchema`, `purchasingReadPaths.inboundSummary`. Don't change it; if it is wrong, stop and comment on the issue                                                                    |
| Generator  | None. Look for one for the new endpoint (`pnpm exec nx g @loomtiq/workspace-plugin:query --help`) and say if it exists; if it does, use it for the summary read's skeleton                                                                                                                        |
| Copy this  | `core/purchasing/application/read-board.ts` and `infra/read-queries.ts` (extend them); `core/quality/api/deps.ts` and `quality.controller.ts` lines 56-65 for how a host-supplied `businessDateOf(branchId)` reaches a read                                                                       |
| Depends on | PUR-T00c (same pull request, first commit; approved by the owner 4 Dec 2026)                                                                                                                                                                                                                      |
| Size       | Large: about 450 changed lines including tests. **Stop rule: if the diff passes 600 lines (not counting the contract commit), stop and tell the planner; the natural split is the summary read as its own commit or task.**                                                                       |

Read `platform/ui/DESIGN.md` first only if you touch a screen (this task touches none). Read `core/purchasing/AGENTS.md` and `core/purchasing/README.md`. Rules 1 to 4 and 6 apply: no raw SQL (use the query builder in `infra/`), only `infra/` reads this module's tables, other modules' data comes through `ports`, and a business date is a plain date.

## What the server computes

**The business date.** Add `businessDateOf?: (branchId: string) => Promise<string>` to `PurchasingDeps` (`api/deps.ts`), pass it through `purchasing.module.ts`, and wire it in `app.module.ts` as quality does today. Rule 4: the windows and `isLate` come from this date and never from `new Date()` inside `core/purchasing`. **It inherits the host's source (planner, 4 Dec; do not block on it):** the host's quality wiring is `plainDateIn(null, new Date())`, the UTC date. Making that source use the branch's time zone and calendar is a separate platform fix, listed in the screen-parity README. Say in the report that "today" is whatever the host supplies. If `businessDateOf` is not supplied, the board read and the summary read refuse with a clear error, not guess. With no active branch they refuse with `outsideScope`.
Which branch: the session's current branch. The read's scope can cover other branches; a window is resolved with the session branch's date. Say so in the module README.

**The query.**

- `stages` is an `IN` over the stage conditions already in `infra/read-queries.ts` (`stageCondition`); `stage` still works; the schema refuses both together, so the code never sees both.
- `search` matches, case-insensitively: the expected receipt number, a purchase order number on any of its lines, and the supplier document reference. **Planner, 4 Dec 2026:** the supplier code or name is not searched in this task. Master-data has no text search (only `readPartiesByIds`), and adding one is another module's change. A follow-up task adds a master-data party search, the `searchSuppliers` port and its wiring in `products/loomtiq/apps/api/src/modules/ports.ts` (where `lookupSuppliers` is wired, not `app.module.ts`).
- `arrivalWindow`: with business date D, `today` is `expected_arrival_date = D`; `next_7_days` is D through D plus 6 (decided by the planner, 4 Dec); `overdue` is `expected_arrival_date < D` and the stage condition for `expected`. A window is turned into the existing `arrivalFrom` and `arrivalTo` bounds (or the extra condition for `overdue`) in the application layer; `infra/` stays a query.

**The row.**

- `purchaseOrderNumbers`: the distinct numbers of the purchase orders of the expected receipt's lines (`expected_receipt_line.purchase_order_line_id` to `purchase_order_line` to `purchase_order.number`), in line order, in **one query for the whole page** (R23: no query per row). A draft purchase order with no number is left out.
- `packageCounts`: declared units are not stored at all today. `saveExpectedReceiptCommand` refuses any line that has units ("not supported yet", `application/expected-receipt.ts:57`), and `read-expected-receipt.ts` returns `units: []`. So an empty list is the true answer for every row, and it means "none declared", not "unknown". Return `[]` and say so in the report. When declared units are stored, this field is where they are counted by type; that is a later task.
- `receivingStartedAt`: there is no gate module, so no true arrival instant exists. The real fact is `goods_receipt.started_at` (when receiving started) of the newest goods receipt that is not discarded; return it as an ISO instant, or null when there is none. Never copy it into `expectedArrivalDate`. PUR-T01d shows it as "Receiving started 08:12", never "Arrived".
- `isLate`: the expected arrival date is before the business date and no receiving has started (stage `expected`). For a goods-receipt-only row it is false. Computed here, never in a screen.
- `declaredUnitCount` stays 0 for the same reason as `packageCounts`.

**The summary** (`GET /v1/purchasing/inbound-board/summary`, permission `purchasing.expected-receipt.view`, as the board). The counts cover the same branches as the board (the caller's scope), dated by the active branch's business date, in as few queries as you can (one grouped query is fine):

- `expectedToday` and `overdue` as defined above, in stage `expected`;
- `unloading` by stage `unloading`;
- `businessDate`: the date used.

## Files

| File                                                                                                              | What                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/purchasing/application/read-board.ts`                                                                       | Build the filter, resolve the window, call the queries, fill the four new fields, parse with the contract schema                                                                                                                                                                  |
| `core/purchasing/application/read-board-summary.ts` (new)                                                         | The summary read                                                                                                                                                                                                                                                                  |
| `core/purchasing/infra/read-queries.ts`                                                                           | `BoardFilter` gains `stages`, `search` terms, the window bounds; a query for purchase order numbers by expected receipt ids; a query for the newest receiving start by expected receipt ids; the summary's counts. If the file nears the limits, a second `read-board-queries.ts` |
| `core/purchasing/api/purchasing.controller.ts`, `deps.ts`, `purchasing.module.ts`                                 | The summary route and `businessDateOf`                                                                                                                                                                                                                                            |
| `products/loomtiq/apps/api/src/app.module.ts`                                                                     | Wire `businessDateOf`                                                                                                                                                                                                                                                             |
| `core/purchasing/tests/integration/purchasing-reads.integration.spec.ts` (and the module's route-permission spec) | The tests below                                                                                                                                                                                                                                                                   |
| `core/purchasing/README.md`                                                                                       | One troubleshooting row: "the board's Next 7 days is empty: check the host's `businessDateOf`", and the glossary words window and business date                                                                                                                                   |

## Acceptance criteria and checks

Name each test after its case (`PUR-T07 TC1`). Integration tests use a real database (`pnpm db:up`); run them only for `core-purchasing`, one project at a time and without the cache (AGENTS.md).

- **AC1** The filters.
  - **TC1** `stages: ['expected', 'unloading']` returns only those stages; `stage` alone still works; both together is refused with a field error.
  - **TC2** `search` finds a row by its expected receipt number, by a purchase order number, and by the supplier document; a non-matching search returns an empty page, not an error.
  - **TC3** With business date 2026-12-10: `today` returns receipts expected on 12-10; `next_7_days` returns 12-10 through 12-16 and not 12-17 or 12-09; `overdue` returns only stage `expected` receipts dated before 12-10. The date is the injected one: the test passes a fixed `businessDateOf`.
  - **TC4** A board read or summary with no `businessDateOf` is refused with a clear error; with no active branch it is refused with `outsideScope`.
- **AC2** The row.
  - **TC5** A receipt with two lines on two purchase orders shows both numbers once each, in line order; a receipt on one order shows one; a goods receipt with no expected receipt shows none.
  - **TC6** `packageCounts` is `[]` for every row. `receivingStartedAt` is the newest non-discarded goods receipt's start as an ISO instant, null for an expected receipt with none; `expectedArrivalDate` is unchanged.
  - **TC7** `isLate` is true for a `expected` receipt dated before the business date, false for one dated on it, false for any other stage.
  - **TC8** The page's purchase order numbers come from one query for the whole page (assert the query count does not grow with the page size, as the module's other read tests do).
- **AC3** The summary.
  - **TC9** With rows for each case, the summary has the right `expectedToday`, `overdue` and `unloading` counts and `businessDate`.
  - **TC10** The summary read needs `purchasing.expected-receipt.view` (the route-permission spec covers the new route) and counts only the caller's branches; the two-tenant isolation case for it is in the module's isolation suite (rule 1).
- **AC4** Honest and safe.
  - **TC11** Every response parses with the contract schemas; a bad query is a field error, not a server error.
  - **TC12** (manual) The purchasing word check prints nothing: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/purchasing`. No `any`, no `as`, no raw SQL, no `new Date()` in `application/` or `infra/` for the business date.
- **AC5** Checks pass, run light and one at a time:
  - `nx run core-purchasing:lint` and `:typecheck`; `pnpm exec nx run loomtiq-api:typecheck`;
  - `pnpm db:up`, then `pnpm exec nx run core-purchasing:integration-test --skip-nx-cache` (this project only);
  - unit specs of the module (`core/purchasing/tests`), including `route-permissions.spec.ts`;
  - `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` once at the end.

## Out of scope

The screen: tiles, tabs, search box, columns (PUR-T01d). The UI port and HTTP client method for the summary, and the memory API (PUR-T01d). Storing declared units. A true `arrivedAt` or the gate and put-away stages (a later module). A review state for goods receipts, and the `inReview` tile counts (the summary has none until a state exists). A branch time zone or calendar (the host's concern; this task only consumes `businessDateOf`). Any change to a contract. Any migration (none is needed: no table changes).

=====
