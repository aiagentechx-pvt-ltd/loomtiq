# DEMO-CHECK: Walk of a stock count with freeze

A script a person follows in the browser on a seeded demo. It is a **test run, not a coding task**. It needs no new tool: Playwright exists in the repo but only the schema playground uses it, and CI runs no browser test (OQ14). It walks the stock-count path that [ADR-0029](../../decisions/0029-stock-count-with-freeze.md) describes: opening a count freezes its scope, variances post as adjustments, and movements into or out of frozen places are refused until the count is posted or cancelled.

**Update this file when a step gets built:** change its "Built today" cell, with the new evidence. Every "Yes" names a route, a screen or a test that exists on the branch. A "Partly" or "No" row says what is missing.

| Field        | Value                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Goal         | Walk a stock count with freeze on a seeded demo and see at once which steps work, which need a task and which are not planned                                          |
| Where        | http://localhost:4200 (web). The API (port 3000) and IAM (port 3100) are running                                                                                       |
| Data         | A demo seeded by the steps in [the API README](../../../products/loomtiq/apps/api/README.md), "Demo seed and reset", **after CNT-T13 was merged** (see the note in §2) |
| Who signs in | Users made on the Users screen, one per role (§2). **The operator types a temporary password for each. Never write a password in the report, a screenshot or a chat**  |
| Time         | About 25 minutes                                                                                                                                                       |
| Output       | The report in §5, plus a screenshot at every step marked 📸                                                                                                            |

## 1. Rules for this run

1. **Change nothing except through the screens.** Don't edit code, run database commands or restart servers during the run.
2. **A step marked "Not built" or "Partly" is skipped or stopped at the part that is not built. Write "Skip, and record it as not built". It is not a bug.**
3. **Do each step once.** If a button seems to do nothing, wait 5 seconds and take a screenshot before trying again.
4. **Record what you see, word for word:** error messages, CNT-… numbers, quantities, status labels, refusal codes in alerts.
5. If a step marked "Yes" fails, **stop there** and finish the report. Don't work around it.
6. Names are examples from the seed; no real person, client or supplier is in the data.

## 2. The demo data and the roles

Made by the seed (`products/loomtiq/apps/api/src/demo/seed-data.ts`):

- **Places:** Store A1 (`STO-A1`, type storage), Store B1 (`STO-B1`, type storage) and the other demo places. Only `STO-B1` holds the count walk's opening stock.
- **Opening stock at `STO-B1`** (`demoOpeningStockB1` in `seed-opening-stock.ts`): `LBL-CARE-01` **400** (care labels). Store A1 still has fabric, buttons and zips from `demoOpeningStock`, so unfrozen moves can use `STO-A1`.
- **The count number series:** `CNT-{seq:5}` (`demoNumberSeries`). The first opened count should read **`CNT-00001`**.
- **The apparel count size** (`packs/industry/apparel/inventory/stock-count.json`): **5,000** lines maximum per count. This demo has one stock key per store, so you cannot walk a scope above the limit in the browser; §3 cites integration tests instead.
- **No open count in the seed.** The walk opens the count itself. A seeded open count on `STO-A1` would freeze the issue walkthrough (Q14).
- **The two roles** of this flow, made by the seed with roles only (no users):

| Role (code)                         | Sign in as it for | Keys it holds                                                                                                                                 |
| ----------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Store in-charge (`store-in-charge`) | Steps O, R, P, X  | material-request view; allocation save and cancel; stock and ledger view; stock-count view, save, approve and cancel (not edit)               |
| Storekeeper (`storekeeper`)         | Steps F, C        | stock and ledger view; put-away save; material-request view; issue-to-production save; transfer save; stock-count view and edit (not approve) |

**Make the two users first (step S1).** The seed makes roles only, no users.

**A demo seeded before CNT-T13 lacks Store B1, its labels, the `CNT-…` series and the split stock-count keys on the store roles.** Run a fresh seed (`pnpm demo:reset`, then the README steps). On the live demo, which is not re-seeded by this script, create `store-in-charge` and `storekeeper` by hand and grant the keys above.

## 3. The flow

Menu names are the ones in the app today: **Inventory → Stock counts**, **Inventory → Stock explorer**. Put-away for the freeze check uses **Purchasing → Put away** (the storekeeper role holds `inventory.put-away.save`).

### S. Sign in

| Step | Do                                                                                                                    | Expected                                                                               | Built today                                                                                                                                                                                                                                                                                                                                            | If not built                            |
| ---- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| S1   | As the owner, open **Administration → Users**. Make two users, give one `store-in-charge` and the other `storekeeper` | Two users, each with one role                                                          | **Yes.** Route `administration/users` (`access.users.view`) in `products/loomtiq/apps/web/src/modules/registry.ts`; roles from `demoRoles` in `seed-data.ts`; test `CNT-T13 TC2` (both roles and their count keys)                                                                                                                                     |                                         |
| S2   | Sign in as the store in-charge                                                                                        | The menu has Inventory with **Stock counts** and **Stock explorer**; no Administration | **Partly.** Menu entries follow `allowsScreen` in `registry.ts` and the stock-count permission keys (`CNT-T03 TC8` in `permissions.spec.ts`). `StockCountList` exists in `core/inventory/ui/stock-count-list.tsx`, but this branch has no `inventory/stock-counts` route in `registry.ts` yet, so the link may be missing until the host wires CNT-T12 | Stop and report when the link is absent |

### O. Open the count (store in-charge)

| Step | Do                                                                                                              | Expected                                                                                             | Built today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | If not built    |
| ---- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| O1   | **Inventory → Stock counts**. Press **Open count**. Choose place **`STO-B1`**, turn on **Blind count**, confirm | **`CNT-00001`**, state **Counting**, places **STO-B1**, **Frozen since** with a branch timestamp. 📸 | **Partly.** `OpenCountDialog` and freeze hint in `core/inventory/ui/open-count-dialog.tsx`; header field in `stock-count-screen.tsx` (`inventory.stockCount.header.frozenSince`); open command `open-stock-count.ts`; tests `CNT-T03 TC4` (open succeeds), `CNT-T09 TC3` (blind open retries one command id), web spec `CNT-T09 TC1` (list table). Route `POST /v1/inventory/stock-counts` (CNT-T07, `stock-count.controller.ts`) and the menu pages (CNT-T12, `stock-counts-page.tsx`); HTTP test in `demo-flow.integration.spec.ts` opens `CNT-00001` on `STO-B1` | Stop and report |
| O2   | Read the open dialog hint                                                                                       | Text that opening freezes the chosen places until the count is posted or cancelled                   | **Yes.** Translation `inventory.stockCount.open.freezeHint` in `platform/ui/src/i18n/en.ts`; shown in `open-count-dialog.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                       |                 |

### F. Freeze (storekeeper, while `CNT-00001` is counting)

Sign out, then sign in as the storekeeper.

| Step | Do                                                                                                                                                               | Expected                                                                                                                    | Built today                                                                                                                                                                                                                                                                                                                                                                                                          | If not built                     |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| F1   | **Purchasing → Put away**. Try to put stock **into `STO-B1`** (for example care labels you received in [DEMO-CHECK-inbound-flow.md](DEMO-CHECK-inbound-flow.md)) | Refused, naming **`CNT-00001`** and `stock_frozen_by_count` (or the plain words the UI maps from that code). 📸 when walked | **Partly.** Put-away screen route `inventory/put-away` in `registry.ts` (`put-away-page.tsx`). Freeze refusal: tests `CNT-T02 TC1` in `count-freeze.integration.spec.ts` (put-away into a frozen place), `CNT-T02 TC5` and `write-error-filter.spec.ts` (HTTP 422 by code). **Skip** when you have no stock in receiving for `LBL-CARE-01` and record **Skip, and cite `CNT-T02 TC1` and `TC5` as evidence**         | Skip, and record it as not built |
| F2   | While the count is still counting, try a **transfer out of `STO-B1`** for `LBL-CARE-01` (any destination in the branch)                                          | Refused with **`stock_frozen_by_count`**, naming **`CNT-00001`** and **`STO-B1`**. 📸                                       | **Partly.** No transfer screen or `inventory/transfer` route in `registry.ts` (searched). The storekeeper role holds `inventory.transfer.save`, and `POST /v1/inventory/movements/transfer` exists in contracts, but only `httpInventoryCommandApi` calls it today. Evidence: `CNT-T02 TC2` (transfer out while count is in review), `CNT-T02 TC1` transfer cases, `refusal-codes.integration.spec.ts` `CNT-T02 TC5` | Skip, and record it as not built |
| F3   | Transfer or put away stock at **`STO-A1`** only (not in the count scope)                                                                                         | The movement **succeeds**; frozen `STO-B1` is unchanged at 400 on hand                                                      | **Partly** for a browser transfer (same as F2). **Yes** for behaviour: `CNT-T02 TC3` posts a transfer on an unfrozen place while another place stays frozen                                                                                                                                                                                                                                                          | Continue                         |

### C. Count (storekeeper)

| Step | Do                                                                        | Expected                                                           | Built today                                                                                                                                                                                                   | If not built    |
| ---- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| C1   | Open **`CNT-00001`**. Read the line for **`LBL-CARE-01`** at **`STO-B1`** | **No expected quantity** (blind). Counted is empty. 📸             | **Yes.** Blind sheet: `CNT-T06 TC2`, `CNT-T08 TC3`, web spec `CNT-T10 TC1` (expected column hidden)                                                                                                           |                 |
| C2   | Enter counted **396**, **Save**, then **Finish counting**                 | State moves to **Variance review** for the in-charge. 📸           | **Yes.** `use-record-counts.ts`; tests `CNT-T04 TC1`–`TC5`, web specs `CNT-T10 TC2`, `CNT-T10 TC3` (finish sends `expectedVersion`)                                                                           | Stop and report |
| C3   | Sign in as the storekeeper again while the count is in review             | **No Post count** button; a **Waiting for review** message instead | **Yes.** `stock-count-screen.tsx` (`showReview` needs `canReview`); seed `CNT-T13 TC2` (storekeeper lacks `inventory.stock-count.approve`); web spec `CNT-T10 TC4` (read-only in review without record right) |                 |

### R. Review (store in-charge)

Sign out, then sign in as the store in-charge.

| Step | Do                                                   | Expected                                                                         | Built today                                                                                                             | If not built |
| ---- | ---------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------ |
| R1   | Open **`CNT-00001`** on the review screen            | Expected **400**, counted **396**, variance **−4** (exact decimals and unit). 📸 | **Yes.** `count-review-section.tsx` (`signedVarianceText`); tests `CNT-T06 TC3`, `CNT-T04 TC10`, web spec `CNT-T11 TC1` |              |
| R2   | Confirm the storekeeper still sees no **Post count** | Storekeeper view unchanged from step C3                                          | **Yes.** Same evidence as C3                                                                                            |              |

### P. Post and check stock (store in-charge)

| Step | Do                                                                             | Expected                                                                                                                                                   | Built today                                                                                                                                                                                                                                                                          | If not built                                             |
| ---- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| P1   | Press **Post count**                                                           | State **Posted**. Under **Adjustments**, one movement id appears as **plain text**, not a link: there is no movements page yet (**#536**). Note the id. 📸 | **Yes.** Post: `post-stock-count.ts`, tests `CNT-T05` and `post-stock-count.integration.spec.ts` (`reasonCode` `count_variance`); web spec `CNT-T11 TC3`. Posted ids: `PostedAdjustments` in `count-review-section.tsx` renders raw movement ids until a host movements route exists |                                                          |
| P2   | **Inventory → Stock explorer**. Choose **`LBL-CARE-01`** at **`STO-B1`**       | On hand **396**. 📸                                                                                                                                        | **Yes.** Route `inventory/stock`; opening stock seed `demoOpeningStockB1`; post integration tests assert balance after variance                                                                                                                                                      |                                                          |
| P3   | Read the line's **History** in the stock line card                            | One row of type **`adjustment`** with reason **`count_variance`**, quantity **−4**. 📸                                                                     | **Yes.** `adjustment` and `count_variance` in domain and contracts; `CNT-T05` posting tests; stock line card History (`inventory/stock` → `StockExplorer`, `stock-line-history.tsx`)                                                                                                                          |                                                          |
| P4   | Repeat step **F2** (transfer out of **`STO-B1`**) now that the count is posted | The transfer **succeeds** (freeze released). 📸 when a transfer screen exists                                                                              | **Partly** for the screen (see F2). **Yes** for release on post: `CNT-T04 TC7` (cancel releases freeze and transfer posts); `post-stock-count.integration.spec.ts` clears `freezing` on places                                                                                       | Skip, and record it as not built when no transfer screen |

### X. Cancel and release (store in-charge)

| Step | Do                                                                                          | Expected                                                               | Built today                                                                                                                                                                                   | If not built |
| ---- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| X1   | Open a **second** count on **`STO-B1`** (blind or not). Then **Cancel count** with a reason | State **Cancelled**; another transfer at **`STO-B1`** is allowed again | **Yes.** Cancel: `cancel-stock-count.ts`; reasons in `stock-count-cancel-reasons.ts` (`entered_in_error`, `recount_needed`, `scope_wrong`); tests `CNT-T04 TC7`–`TC8`; web spec `CNT-T11 TC4` |              |

### Z. Count size (not walkable in this demo)

| Step | Do                                                                      | Expected if it existed                                                                 | Built today                                                                                                                                                                                                                                                                             | If not built                     |
| ---- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Z1   | Open a count whose scope has **more lines than the pack limit (5,000)** | Refused with **`count_scope_too_large`**, naming the line count and the limit          | **Not walkable.** Demo has one key at `STO-B1`. Evidence: `CNT-T03 TC4` and `CNT-T03 TC10` in `open-stock-count.integration.spec.ts`; web spec `CNT-T09 TC5` (scope-too-large message before submit); pack file `stock-count.json`; `CNT-T13 TC4` in `ports.spec.ts` (host reads 5,000) | Skip, and record it as not built |
| Z2   | Post a count with **more than 500 variance lines**                      | Several **`adjustment`** movements in **one transaction**, each with at most 500 lines | **Not walkable** in the demo seed. Evidence: `CNT-T05 TC9` and `CNT-T05 TC10` in `post-stock-count.integration.spec.ts`; `CNT-T11 TC5` and `count-review-logic.spec.ts` (`CNT-T11 TC5` batches of 500)                                                                                  | Skip, and record it as not built |

### N. Not planned or not built

| Step | Look for                                        | Expected if it existed                                                           | Built today                                                                                                  | If not built                     |
| ---- | ----------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| N1   | Handheld counting                               | A count sheet on a phone or scanner                                              | **No.** No stock-count code in `products/loomtiq/apps/mobile` (searched; §6, TC2)                            | Skip, and record it as not built |
| N2   | Found stock (counting a key that did not exist) | A line for stock that was not on the snapshot                                    | **No, by decision Q6.** Only snapshot keys count; README names found stock as later work                     | Skip, and record it as not built |
| N3   | Count **without** a freeze                      | A flag to open a count that does not block movements                             | **No, by decision Q1.** Every count in this phase freezes (ADR-0029)                                         | Skip, and record it as not built |
| N4   | ABC schedules or cycle-count calendars          | Scheduled counts by class                                                        | **No.** No schedule tables or screens (searched; §6, TC2)                                                    | Skip, and record it as not built |
| N5   | Variance **threshold** approval                 | A second approver above a limit (M3-Q6)                                          | **No.** Whoever holds `inventory.stock-count.approve` posts; threshold stays open                            | Skip, and record it as not built |
| N6   | Printed count sheets                            | A PDF or print layout of lines to tick                                           | **No.** No print route for counts (searched; §6, TC2)                                                        | Skip, and record it as not built |
| N7   | Barcode scanning on the count sheet             | Scan an item code into counted quantity                                          | **No.** Counted fields are typed; no scan component on `CountEntryTable` (searched; §6, TC2)                 | Skip, and record it as not built |
| N8   | Storekeeper home tiles for counts               | A tile such as "Cycle counts" or open counts on **Inventory → Storekeeper home** | **Yes.** The **Open counts** tile (`home-work-tiles.tsx`) shows the counts in the counting state, with the first two places, and opens **Inventory → Stock counts**. It shows a dash and "Needs access to stock counts" without the stock-count view grant; tests `INV-W2 TC1` and `INV-W2 TC2` in `slice-pages.spec.tsx` | Stop and report |

## 4. Also look at

Note anything that looks broken, misaligned, cut off or in the wrong language. Don't change it.

| #   | Check                                                                 | Expected                                                                |
| --- | --------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| U1  | A user without `inventory.stock-count.view` types the stock-count URL | An access-denied page, not a blank one                                  |
| U2  | Posted **Adjustments** links on a posted count                        | Plain movement **UUIDs** until **#536** adds a movements page           |
| U3  | Quantities on the sheet and review                                    | Exact decimals with the unit, no JavaScript rounding                    |
| U4  | Breadcrumbs or header on the count page                               | The count number (`CNT-00001`), never a long internal id alone as title |

## 5. Report

Reply with this table, filled in, plus the screenshots. Never put a password in it.

| Step  | Pass / Fail / Skipped | What you saw (exact text, numbers) | Matches the table above (yes or no) |
| ----- | --------------------- | ---------------------------------- | ----------------------------------- |
| S1–S2 |                       |                                    |                                     |
| O1–O2 |                       | Count number:                      |                                     |
| F1–F3 |                       | Refusal text for F1/F2:            |                                     |
| C1–C3 |                       | Counted quantity:                  |                                     |
| R1–R2 |                       | Variance:                          |                                     |
| P1–P4 |                       | Movement id(s):                    |                                     |
| X1    |                       | Cancel reason:                     |                                     |
| Z1–Z2 |                       |                                    |                                     |
| N1–N8 |                       |                                    |                                     |
| U1–U4 |                       |                                    |                                     |

"Matches the table above" is **yes** when a "Yes" step passed, or a "No" or "Partly" step really was missing. It is **no** when a "Yes" step failed, or a "No" step turned out to work: that is a finding.

Then list: **blocking problems** (step and exact error text), **wrong results**, **look and feel**, **console errors**, and **steps marked not built that you skipped**. Don't fix anything.

## 6. Checks for whoever updates this script

- **TC1:** for each "Yes" row, open the cited file and name the line. For a test name, run `git grep -n "<name>"`.
- **TC2:** run `git grep -n -i -E "handheld|found.?stock|cycle.?count|abc.?schedule|threshold.?approv|printed.?count|barcode|BarcodeDetector|cycle counts" -- core products platform`. Explain every hit. On the branch of this document the pattern should find no handheld count UI, no found-stock count flow, no ABC scheduler and no count print layout; any `cycle count` hit in design text only keeps N4 as "No" (N8, the Open counts tile, is built).
- **TC3:** one dry run on a seeded local demo (`pnpm demo:reset`, then the README steps), after CNT-T12 host routes and count HTTP routes are wired if they were missing when this file was written. Paste the filled report. _Not yet run: the owner or planner fills §5 and pastes it here._

### Dry-run report (to be pasted)

| Step | Pass / Fail / Skipped | What you saw | Matches the table above |
| ---- | --------------------- | ------------ | ----------------------- |
|      |                       |              |                         |
