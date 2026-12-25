# DEMO-CHECK: Walk of the issue flow, from the allocation board to the cutting floor

A script a person follows in the browser on a seeded demo. It is a **test run, not a coding task**. It needs no new tool: Playwright exists in the repo but only the schema playground uses it, and CI runs no browser test (OQ14). It continues [DEMO-CHECK-inbound-flow.md](DEMO-CHECK-inbound-flow.md), which stops at put-away, and starts from the stock that flow leaves in Store A1 (the seed already holds the same stock, so this walk needs no inbound first).

**Update this file when a step gets built:** change its "Built today" cell, with the new evidence. Every "Yes" names a route, a screen or a test that exists on the branch. A "Partly" or "No" row says what is missing.

| Field        | Value                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Goal         | Walk a material request from the allocation board to the production place and see at once which steps work, which need a task and which are not planned                |
| Where        | http://localhost:4200 (web). The API (port 3000) and IAM (port 3100) are running                                                                                       |
| Data         | A demo seeded by the steps in [the API README](../../../products/loomtiq/apps/api/README.md), "Demo seed and reset", **after MRI-T20 was merged** (see the note in §2) |
| Who signs in | Users made on the Users screen, one per role (§2). **The operator types a temporary password for each. Never write a password in the report, a screenshot or a chat**  |
| Time         | About 20 minutes                                                                                                                                                       |
| Output       | The report in §5, plus a screenshot at every step marked 📸                                                                                                            |

## 1. Rules for this run

1. **Change nothing except through the screens.** Don't edit code, run database commands or restart servers during the run.
2. **A step marked "Not built" or "Partly" is skipped or stopped at the part that is not built. Write "Skip, and record it as not built". It is not a bug.**
3. **Do each step once.** If a button seems to do nothing, wait 5 seconds and take a screenshot before trying again.
4. **Record what you see, word for word:** error messages, MR-… numbers, quantities, status labels.
5. If a step marked "Yes" fails, **stop there** and finish the report. Don't work around it.
6. Names are examples from the seed; no real person, client or supplier is in the data.

## 2. The demo data and the roles

Made by the seed (`products/loomtiq/apps/api/src/demo/seed-data.ts`):

- **Places:** Store A1 (`STO-A1`, type storage) and Cutting floor (`PRD-01`, type production).
- **Opening stock at `STO-A1`** (`demoOpeningStock` in `seed-opening-stock.ts`): `FAB-WOV-01` 120, `BTN-SHELL-01` 600, `ZIP-NYL-01` 100. All Available, so the first request can be allocated before any inbound.
- **Two open material requests** to `PRD-01` (`demoMaterialRequests`):
  - `MR-00001`, for `CO-1001`, needed tomorrow: `FAB-WOV-01` 80 and `BTN-SHELL-01` 400. Covered by the opening stock.
  - `MR-00002`, for `CO-1002`, needed in three days: `ZIP-NYL-01` 300 and `THR-POLY-01` 30. Short: the zips are 100 of 300 and the thread has no stock.
- **The two roles** of this flow, made by the seed with roles only (no users):

| Role (code)                         | Sign in as it for | Keys it holds                                                                                            |
| ----------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------- |
| Store in-charge (`store-in-charge`) | Steps B, A, X     | request view, allocation save and cancel, stock and ledger view                                          |
| Storekeeper (`storekeeper`)         | Steps I, V        | stock and ledger view, put-away save, request view, issue-to-production save. It holds no allocation key |

**Make the two users first (step S1).** The seed makes roles only, no users.

**A demo seeded before MRI-T20 has none of this.** It has no `PRD-01`, no opening stock, no `MR-…` requests and no store roles, and the seed refuses a tenant that already has items. Run a fresh seed (`pnpm demo:reset`, then the README steps). On the live demo, which is not re-seeded by this script, the `store-in-charge` and `storekeeper` roles must be created by hand, and there is no request to walk until someone adds one, because **no screen raises a request** (row A0).

## 3. The flow

Menu names are the ones in the app today: **Inventory → Allocation board**, **Inventory → Stock explorer**.

### S. Sign in

| Step | Do                                                                                                                    | Expected                                                                                   | Built today                                                                                                                                                                                                      | If not built |
| ---- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| S1   | As the owner, open **Administration → Users**. Make two users, give one `store-in-charge` and the other `storekeeper` | Two users, each with one role                                                              | **Yes.** Route `administration/users` (`access.users.view`) in `products/loomtiq/apps/web/src/modules/registry.ts`; roles from `demoRoles` in `seed-data.ts`; test `MRI-T20 TC1` (both roles exist after a seed) |              |
| S2   | Sign in as the store in-charge                                                                                        | The menu has Inventory with **Allocation board** and **Stock explorer**; no Administration | **Yes.** Menu follows the role's keys (`allowsScreen` in `registry.ts`); route `inventory/allocation` needs `inventory.material-request.view`; test `MRI-T18 TC1` (link only with the view right)                |              |

### B. The board

| Step | Do                               | Expected                                                                                                                                                                          | Built today                                                                                                                                                                                                                                             | If not built |
| ---- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| B1   | **Inventory → Allocation board** | Four tiles: "Lines needed", "Fully covered", "Covered after inspection", "Short". 📸                                                                                              | **Yes.** Route `inventory/allocation` (MRI-T18) in `registry.ts`; `allocation-summary-tiles.tsx` in `core/inventory/ui`; `GET /v1/inventory/allocation-board/summary` (`allocation.controller.ts`); test `MRI-T15 TC1` (the four counts), `MRI-T11 TC3` |              |
| B2   | Read the rows                    | Rows for `MR-00001` (`FAB-WOV-01`, `BTN-SHELL-01`) show "Can allocate 80" and "Can allocate 400" with an **Allocate** button. Rows for `MR-00002` show "Short" with no button. 📸 | **Yes.** `allocation-board-table.tsx`; `GET /v1/inventory/allocation-board`; tests `MRI-T15 TC2` (each coverage kind in words), `MRI-T20 TC3` (first request coverable, second short)                                                                   |              |

### A. Allocate (store in-charge)

| Step | Do                                                                                                                 | Expected                                                                                        | Built today                                                                                                                                                                                                                        | If not built                     |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| A0   | Look for a way to **raise a request** on a screen                                                                  | A form to ask for stock for a production place                                                  | **No.** Only the API takes it: `POST /v1/inventory/material-requests` (`material-request.controller.ts`). No screen. Task #T24                                                                                                     | Skip, and record it as not built |
| A1   | On the `MR-00001` row press **Allocate 80**                                                                        | The dialog "Allocate stock" lists "Hold 80 at Store A1" for `FAB-WOV-01`, and nothing short. 📸 | **Yes.** `allocate-dialog.tsx`, `use-allocate.ts`; `GET /v1/inventory/allocations/proposal`; test `MRI-T16 TC1` (each place and quantity to hold, and what is short)                                                               |                                  |
| A2   | Press **Allocate**. Do the same for the `BTN-SHELL-01` row, or select both rows and use **Auto-allocate selected** | The dialog closes; both `MR-00001` rows say **Allocated** and show an **Issue** link. 📸        | **Yes.** `POST /v1/inventory/allocations`; tests `MRI-T16 TC2` (one command, one id, board reloads), `MRI-T20 TC2` (allocate through the API); the in-charge can allocate because `inventory.allocation.save` is a key of the role |                                  |
| A3   | Sign in as the storekeeper and open the board                                                                      | **No Allocate button and no row selection** appear                                              | **Yes.** Test `MRI-T16 TC4` (no allocate button and no selection without the permission)                                                                                                                                           |                                  |

### X. See the held stock

| Step | Do                                                                     | Expected                                                   | Built today                                                                                                                                                                                               | If not built |
| ---- | ---------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| X1   | **Inventory → Stock explorer**. Choose the `FAB-WOV-01` line at `STO-A1`. The stock line card opens beside the table | On hand 120, **Reserved 80**. The state is "Available". 📸 | **Yes.** Route `inventory/stock`; `stock-line-panel.tsx` and `stock-detail.tsx` show the "Reserved" field; test `INV-T09 TC4` (the reserved field shows a quantity or a dash); `MRI-T20 TC2` asserts 80 reserved after the allocate |              |

### I. Issue (storekeeper)

| Step | Do                                                                                    | Expected                                                                                                                                                                    | Built today                                                                                                                                                                                                                              | If not built |
| ---- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| I1   | Sign in as the storekeeper. On the board press **Issue** on an `MR-00001` row         | The page "Issue stock" shows the request `MR-00001`, for `CO-1001`, production place `PRD-01`, and the held lines with "Held" 80 and 400, each with a quantity to issue. 📸 | **Yes.** Route `inventory/issue/*` (`inventory.issue-production.save`) in `registry.ts`; `issue-screen.tsx`, `issue-table.tsx`; tests `MRI-T17 TC1`, `MRI-T18 TC2` (the issue page opens for an allocated row, number in the breadcrumb) |              |
| I2   | Press **Confirm issue**                                                               | An "Issued" message, with links "Back to the allocation board" and "See the stock". 📸                                                                                      | **Yes.** `POST /v1/inventory/material-requests/issue`; test `MRI-T17 TC3` (one command, one id, then the links); `MRI-T20 TC2` (issue closes the request)                                                                                |              |
| I3   | Type a quantity above the held one on a second request, or a word instead of a number | An inline error and **Confirm issue** stays off                                                                                                                             | **Yes.** Tests `MRI-T17 TC2`, `MRI-T17 TC4` (a quantity above the reservation is said in plain words). Needs an allocated request: allocate `MR-00002` only after an inbound walk, or skip this step                                     |              |

### V. Check the result

| Step | Do                                                     | Expected                                                                    | Built today                                                                                                                                                                                                                                                                                                   | If not built               |
| ---- | ------------------------------------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| V1   | Press **See the stock**. Find `FAB-WOV-01` at `PRD-01` | 80 at `PRD-01`, state **"Issued to production"**; `STO-A1` now holds 40. 📸 | **Yes.** The apparel pack rule `issued` for production places in `packs/industry/apparel/inventory/stock-states.json`; label test in `core/inventory/tests/apparel-allocation-policy.spec.ts`; `MRI-T20 TC2` (80 at `PRD-01`, 40 at `STO-A1`). No browser test reads the label on the screen, so look closely | Record what the state says |
| V2   | Open that line and read its **History**                  | A row of type `issue_production` naming `MR-00001`, to `PRD-01`. 📸         | **Yes.** `issue_production` in `core/inventory/domain/movement-type.ts`; test `MRI-T20 TC2` (one such entry, source document `MR-00001`)                                                                                                                                                                      |                            |
| V3   | Back on **Allocation board**                           | `MR-00001` no longer appears; `MR-00002` still does, short                  | **Yes.** Test `MRI-T11 TC4` (lines of closed and cancelled requests are left out); `MRI-T20 TC2` (request state is closed)                                                                                                                                                                                    |                            |

### O. Optional, after the inbound walk

| Step | Do                                                                                               | Expected                                                                                                                                                                             | Built today                                                                                                                                           | If not built |
| ---- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| O1   | Walk [DEMO-CHECK-inbound-flow.md](DEMO-CHECK-inbound-flow.md) to put-away, then reload the board | `ZIP-NYL-01` of `MR-00002` changes from "Short" to "Can allocate" once 200 more are put away; `THR-POLY-01` reads "Waiting on inspection or put-away" while its lot is in quarantine | **Yes.** Tests `MRI-T11 TC3` (stock on a quality place counts as waiting, not free), `MRI-T20 TC3` (comment on the thread line waiting on inspection) |              |

### N. Not planned or not built

| Step | Look for                                     | Expected if it existed                   | Built today                                                                                                                                         | If not built                     |
| ---- | -------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| N1   | A tile or list of "who is holding stock"     | Holders of reservations                  | **No.** Task #T22                                                                                                                                   | Skip, and record it as not built |
| N2   | A "Picks to issue" tile on the board         | A count of allocated lines to issue      | **No.** Task #T23                                                                                                                                   | Skip, and record it as not built |
| N3   | A handheld pick of the held stock            | A pick task on a handheld                | **No.** No pick code in `products/loomtiq/apps/mobile` (searched; §6, TC2)                                                                          | Skip, and record it as not built |
| N4   | A gate pass for the stock going to the floor | A document to carry out of the store     | **No.** No gate-pass code in `core`, `products` or `platform` (searched; §6, TC2)                                                                   | Skip, and record it as not built |
| N5   | A shade rule when allocating                 | Allocation that keeps one shade together | **No.** The allocation policy of the apparel pack takes the first in first; `shade` appears only as an attribute code in tests (§6, TC2)            | Skip, and record it as not built |
| N6   | Returning leftovers from the floor           | A return from `PRD-01` to the store      | **No screen.** The movement type `return_production` exists in `movement-type.ts`; no screen or route in `core/inventory/ui` or the web app uses it | Skip, and record it as not built |

## 4. Also look at

Note anything that looks broken, misaligned, cut off or in the wrong language. Don't change it.

| #   | Check                                                                    | Expected                                         |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------ |
| U1  | A user without `inventory.issue-production.save` types the issue address | An access-denied page, not a blank one           |
| U2  | Breadcrumbs on the issue page                                            | The request number (`MR-00001`), never a long id |
| U3  | Quantities on the board and the issue page                               | The exact quantity with its unit, no rounding    |

## 5. Report

Reply with this table, filled in, plus the screenshots. Never put a password in it.

| Step  | Pass / Fail / Skipped | What you saw (exact text, numbers) | Matches the table above (yes or no) |
| ----- | --------------------- | ---------------------------------- | ----------------------------------- |
| S1–S2 |                       |                                    |                                     |
| B1–B2 |                       |                                    |                                     |
| A0–A3 |                       |                                    |                                     |
| X1    |                       |                                    |                                     |
| I1–I3 |                       |                                    |                                     |
| V1–V3 |                       | State at `PRD-01`:                 |                                     |
| O1    |                       |                                    |                                     |
| N1–N6 |                       |                                    |                                     |
| U1–U3 |                       |                                    |                                     |

"Matches the table above" is **yes** when a "Yes" step passed, or a "No" or "Partly" step really was missing. It is **no** when a "Yes" step failed, or a "No" step turned out to work: that is a finding.

Then list: **blocking problems** (step and exact error text), **wrong results**, **look and feel**, **console errors**, and **steps marked not built that you skipped**. Don't fix anything.

## 6. Checks for whoever updates this script

- **TC1:** for each "Yes" row, open the cited file and name the line.
- **TC2:** run `git grep -n -i -E "pick.?task|gate.?pass|shade" -- core products`. Explain every hit. On the branch of this document the pattern finds no `pick.?task` and no `gate.?pass`. Every `shade` hit is a test or fixture that uses `shade` as a package or lot attribute code (`core/contracts/tests/inventory-commands.spec.ts`, the purchasing declared-package and expected-receipt tests and fixtures) or the host ports test (`products/loomtiq/apps/api/src/modules/ports.spec.ts`: the `shade` attribute and the `shade_band` inspection measure). None is an allocation or issue rule, so rows N3 to N5 stay "No".
- **TC3:** one dry run on a seeded local demo (`pnpm demo:reset`, then the README steps). Paste the filled report. _Not yet run: the owner or planner fills §5 and pastes it here._

### Dry-run report (to be pasted)

| Step | Pass / Fail / Skipped | What you saw | Matches the table above |
| ---- | --------------------- | ------------ | ----------------------- |
|      |                       |              |                         |
