# DEMO-CHECK: Walk of the 4-point inspection, from the held rolls to the decision per roll

A script a person follows in the browser on a seeded demo. It is a **test run, not a coding task**. It continues [DEMO-CHECK-inspection-and-requests.md](DEMO-CHECK-inspection-and-requests.md), which decides a whole lot; this one inspects each roll with the 4-point standard, then releases some rolls and rejects others in one decision.

**Update this file when a step gets built:** change its "Built today" cell, with the new evidence. Every "Yes" names a route, a screen or a test that exists on the branch. A "Partly" or "No" row says what is missing.

| Field        | Value                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Goal         | Walk the 4-point flow of #937 in the browser and see at once which steps work, which need a task and which are not planned                                  |
| Where        | http://localhost:4200 (web). The API (port 3000) and IAM (port 3100) are running. See W1 for how to serve the web app                                       |
| Data         | A demo seeded by the steps in [the API README](../../../products/loomtiq/apps/api/README.md), "Demo seed and reset", then the preparation in §2             |
| Who signs in | Users made on the Users screen, one per role (§2). **The operator types a password for each. Never write a password in the report, a screenshot or a chat** |
| Time         | About 30 minutes, plus the preparation                                                                                                                      |
| Output       | The report in §5, plus a screenshot at every step marked 📸                                                                                                 |

## 1. Rules for this run

1. **Change nothing except through the screens**, once the preparation in §2 is done. Don't edit code, run database commands or restart servers during the run.
2. **A step marked "No" or "Partly" is skipped or stopped at the part that is not built. Write "Skip, and record it as not built".**
3. **Do each step once.** If a button seems to do nothing, wait 5 seconds and take a screenshot before trying again.
4. **Record what you see, word for word:** error messages, GRN-…, INSP-… and PKG-… numbers, figures, status labels.
5. If a step marked "Yes" fails, **stop there** and finish the report. Don't work around it.
6. Names are examples from the seed; no real person, client or supplier is in the data.

## 2. The demo data, the roles and the preparation

Made by the seed (`products/loomtiq/apps/api/src/demo/seed-data.ts`):

- **Places:** Quarantine bay (`QUA-01`) and Inspection area (`INS-01`), both type quality.
- **Items that need inspection:** `FAB-WOV-01`, `THR-POLY-01` and, since #1035, `FAB-TWL-01`. Of these only `FAB-TWL-01` is kept in handling units (`demoItemsKeptInUnits`).
- **The default standard:** "4-point, woven fabric" (`four_point_woven` in `packs/industry/apparel/quality/standards.json`): grade A up to 28 points per 100 square yards, B up to 40, C above that fails; the lot average may be at most 20; at least 1 roll.

| Role (code)                             | Sign in as it for | Keys that matter here                                                                            |
| --------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------ |
| Buyer (`buyer`)                         | P1                | purchase order save, expected receipt view, save and edit                                        |
| Receiving clerk (`receiving-clerk`)     | P4, R1, S4        | goods receipt save, inspection request view                                                      |
| Quality inspector (`quality-inspector`) | S, C, F, D        | inspection view and save, disposition save, status change save, and since #1260 the point limits |
| Storekeeper (`storekeeper`)             | V                 | stock and ledger view                                                                            |

**Since #1035** the seed receives three rolls of `FAB-TWL-01` into the inspection area, so a new run can skip P1 to P4 and R1 and start at R2 with that request. In R2 and V1 read `INS-01` for `QUA-01`, and 273 m for 273 pcs. The rest of this section describes the run of 23 Dec 2026, before that change.

**The seed gives no fabric in rolls, and the web app can't record rolls on a receipt.** `FAB-WOV-01` has opening stock, so inventory refuses to start keeping it in units. The walk therefore uses `THR-POLY-01`, which has no stock, as the item on the rolls. The preparation:

| Step | Do                                                                                                                                                      | Built today                                                                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0   | As the owner, make the four users on **Administration → Users**                                                                                         | **Partly.** The user is saved, but the temporary password never appears (finding 2 in §6)                                                                |
| P1   | As the buyer, upload a purchase order for `SUP-BG-01`: `THR-POLY-01`, 273 pieces (**Purchase orders → Upload purchase orders**)                         | **Yes.** `order-import-upload.tsx` in `core/purchasing/ui`                                                                                               |
| P2   | As the owner, turn on handling units for `THR-POLY-01`                                                                                                  | **No screen.** `POST /v1/inventory/tracking-policy/dimensions` with `handlingUnitTracked: true`                                                          |
| P3   | Upload a packing list with three packages of type `roll`, 91 pieces and an actual length of 91 m each (**Inbound control tower → Upload packing list**) | **Partly.** `packing-list-upload.tsx`. On a demo seeded before #1033 the buyer is refused (finding 3 in §6)                                              |
| P4   | As the clerk, open the receipt, count 273 at `QUA-01`, press **Save draft**, then record the three rolls on a pallet                                    | **Partly.** The web screen says "Pallets are not tracked yet". The field app records a roll with `POST /v1/purchasing/goods-receipts/:id/received-units` |

**Without P2 to P4** a person can still walk S to F on the screens alone, with one roll: receive the seeded `ER-00001` into `QUA-01`. The 100 m of `FAB-WOV-01` become one request, and the capture screen shows the lot as "Roll WOV-LOT-2 · 1 of 1" (the lot the delivery announces). Step D2 needs more than one roll.

## 3. The flow

Menu names are the ones in the app today: **Warehouse · GRN → Inbound control tower**, **Inspection → Worklist**, **Inventory → Stock explorer**, **Inventory → Stock movements**.

### W. Serve the web app

| Step | Do                | Expected                      | Built today                                                                                                                                                                                                                          | If not built             |
| ---- | ----------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| W1   | Start the web app | Every page of this walk opens | **Partly.** The production build works: `pnpm exec nx run loomtiq-web:build`, then `vite preview --port 4200` in `products/loomtiq/apps/web`. With `pnpm serve:web` the inbound board shows "Something went wrong" (finding 4 in §6) | Use the production build |

### R. Receive the rolls (receiving clerk)

| Step | Do                                                                        | Expected                                                                                                               | Built today                                                                                                                                                                                       | If not built |
| ---- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| R1   | On the receipt of P4 press **Review & confirm GRN**, then **Confirm GRN** | "Confirmed as GRN-…", received 273 pcs, 3 packages declared. 📸                                                        | **Yes** for the confirm: `review-actions.tsx`, `goods-receipt-confirm.ts`; test `#963 TC2` in `four-point-host.integration.spec.ts` receives three rolls into `QUA-01`. Recording the rolls is P4 |              |
| R2   | As the inspector open **Inspection → Worklist**                           | One card in **Ready to inspect**: INSP-…, 273 pcs, "At QUA-01 Quarantine bay", "Handling units: 3", with **Start**. 📸 | **Yes.** Route `quality/worklist` in `registry.ts`; `worklist-card.tsx`; tests `#956 TC1`, `#964 TC1`                                                                                             |              |

### S. Start (quality inspector)

| Step | Do                                       | Expected                                                                                                       | Built today                                                                                                                                   | If not built |
| ---- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| S1   | Press **Start**                          | "Start inspection INSP-…" with "4-point, woven fabric" already chosen. 📸                                      | **Yes.** `start-inspection-dialog.tsx`; the pack marks the standard `isDefault`; tests `#956 TC2`, `#963 TC1`                                 |              |
| S2   | Press **Start** in the dialog            | The card moves to **In progress**: "Inspected 0 of 3", with **Continue**. 📸                                   | **Yes.** `POST /v1/quality/requests/:requestId/inspection/start`; test `#956 TC3`                                                             |              |
| S3   | Press **Continue**                       | "Capture: 4-point, woven fabric", "Roll PKG-… · 1 of 3", and "Still needed: Actual length, Cuttable width." 📸 | **Yes.** Route `quality/inspections/*` (`quality.inspection.save`) in `quality-routes.ts`; `capture-screen.tsx`; tests `#964 TC1`, `#959 TC3` |              |
| S4   | As the receiving clerk open the worklist | The card has no **Start**                                                                                      | **Yes.** Tests `#956 TC1`, `#964 TC1`                                                                                                         |              |

### C. Capture (quality inspector)

| Step | Do                                                                     | Expected                                                                          | Built today                                                                            | If not built |
| ---- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------ |
| C1   | On roll 1 type the length 91.0 m and the width 57 in                   | "Area 91 m × 57 in", 0 points, "Grade A · Pass"                                   | **Yes.** `measurements-card.tsx`; tests `#959 TC2`, `#947 TC1`                         |              |
| C2   | Add a hole (4 points) at 12.5 m, position LT                           | One row in **Defects**; the live figure is 2.5. A hole offers only "4 points". 📸 | **Yes.** `add-defect-card.tsx`; tests `#961 TC1`, `#961 TC2`                           |              |
| C3   | Add a slub, then press **Undo last**                                   | The slub goes and the figure is 2.5 again                                         | **Yes.** `POST …/void` through `use-capture-commands.ts`; tests `#961 TC3`, `#947 TC6` |              |
| C4   | Add two more holes and a slub of 2 points: 14 points                   | **8.9**, "= 14 points over 91 m × 57 in", "Grade A · Pass". 📸                    | **Yes.** Tests `#954 TC1`, `#963 TC2`                                                  |              |
| C5   | Press **Finish roll and scan next**                                    | Roll 1 says "Finished"; roll 2 opens                                              | **Yes.** Test `#961 TC5`                                                               |              |
| C6   | Give roll 2 the same readings and defects, and finish it               | 8.9 again                                                                         | **Yes.** As C4 and C5                                                                  |              |
| C7   | On roll 3 record the same size and 16 holes (64 points), and finish it | **40.6**, "Grade C · Fail". 📸                                                    | **Yes.** Tests `#954 TC2`, `#963 TC3`                                                  |              |

### F. Finish the lot (quality inspector)

| Step | Do                                                                                                 | Expected                                                                                           | Built today                                                                                                                                                                                                                                                   | If not built                                                          |
| ---- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| F1   | Before a roll with readings is finished, press **Finish lot** twice (button, then dialog)          | "Finish every unit with results before finishing the lot." The dialog stays open                   | **Yes.** Tests `#962 TC2`, `#949 TC4`                                                                                                                                                                                                                         |                                                                       |
| F2   | With every roll finished, press **Finish lot**, read "Roll finished: 3 of 3", press **Finish lot** | The dialog closes and the worklist opens. The card is in **Awaiting decision** with **Decide**. 📸 | **Partly.** The server finishes the lot (figure 19.5), but the dialog stays open and says "Not saved. Check the connection and try again." (finding 1 in §6). `finish-lot-dialog.tsx`; tests `#962 TC1` and `#964 TC1` pass because they use an in-memory API | Press **Cancel** and open the worklist. Do not press Finish lot again |

### D. Decide (quality inspector)

| Step | Do                                                  | Expected                                                                                                                                                                                                | Built today                                                                                                                        | If not built |
| ---- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| D1   | Press **Decide** on the card                        | "Units inspected 3 of 3", average 19.5, "Failed units 1", and a table with 8.9 Pass, 8.9 Pass, 40.6 Fail. **Release the lot** can't be used: "A unit that failed its inspection cannot be released." 📸 | **Yes.** Route `quality/requests/*`; `test-results-card.tsx`, `disposition-options.ts`; tests `#957 TC1` to `#957 TC3`, `#951 TC2` |              |
| D2   | Choose **Partial release**                          | "Release 2 units to Available; block 1 as rejected". Roll 3 is ticked and locked; Remarks becomes required. 📸                                                                                          | **Yes.** `unit-actions-table.tsx`, `partial-release.ts`; tests `#958 TC1`, `#958 TC3`                                              |              |
| D3   | Type a remark and press **Confirm partial release** | "Partly released", status "Decided". 📸                                                                                                                                                                 | **Yes.** `POST /v1/quality/requests/:requestId/disposition`; tests `#958 TC2`, `#952 TC1`, `#963 TC3`                              |              |

### V. Check the result (storekeeper)

| Step | Do                                                   | Expected                                                                                                                                                                                          | Built today                                                                                            | If not built |
| ---- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------ |
| V1   | **Inventory → Stock explorer**, Status **Available** | Rolls 1 and 2 are listed at `QUA-01`, roll 3 is not. Their State reads **"Quarantine"**, because the pack names stock by its place until it is put away (`stock-states.json`, rule `quality`). 📸 | **Yes.** Route `inventory/stock`; test `#963 TC3` (two available, one blocked)                         |              |
| V2   | Clear the filter and open roll 3                     | State "Rejected", Status "Blocked", Status reason "rejected"; History has one `status_change` row by the inspector. 📸                                                                            | **Yes.** `stock-line-panel.tsx`; test `#963 TC3`                                                       |              |
| V3   | **Inventory → Stock movements**                      | **One** `status_change` with **3** lines, reason `quality_partial`. Its Document is empty: it doesn't name the INSP number. 📸                                                                    | **Yes.** Route `inventory/movements`; tests `#952 TC1`, `#963 TC3` (one movement, also after a repeat) |              |

### N. Not planned or not built

| Step | Look for                             | Expected if it existed                            | Built today                                                                                                                                                            | If not built                     |
| ---- | ------------------------------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| N1   | A sampling plan that picks the rolls | The system names the rolls to inspect             | **No.** The inspector picks (#937, Q2). The standard holds only `minimumUnits`. The decision screen says "Not available yet: the sampling plan cannot be raised here." | Skip, and record it as not built |
| N2   | Limits per buyer                     | A buyer's own limit decides the grade             | **No.** One set of limits, in the pack (#937, Q3)                                                                                                                      | Skip, and record it as not built |
| N3   | Overriding a roll's result           | A second person changes the verdict with a reason | **No.** No such command in `core/quality` (#937, Q13)                                                                                                                  | Skip, and record it as not built |
| N4   | Reopening a finished roll or lot     | The roll takes readings again                     | **No.** A finished roll refuses capture (test `#949 TC1`)                                                                                                              | Skip, and record it as not built |
| N5   | A photo of a defect                  | A picture on the defect's row                     | **No.** No photo field in `core/contracts/src/quality-capture.ts` (#937, Q13)                                                                                          | Skip, and record it as not built |
| N6   | The defect map                       | A drawing of the roll with its defects            | **No.** The defects are a table only (#937, Q13)                                                                                                                       | Skip, and record it as not built |
| N7   | Shade groups                         | Rolls grouped by shade                            | **No.** The Groups tile says "Grouping by result is not set up yet"                                                                                                    | Skip, and record it as not built |

## 4. Also look at

| #   | Check                                                  | Expected                                                                                       |
| --- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| U1  | The name of a roll on the capture and decision screens | The system's code (`PKG-…`). The supplier's own roll number from the packing list is not shown |
| U2  | Figures                                                | One decimal for points per 100 square yards, no decimals for total points                      |
| U3  | Lengths on a finished roll                             | The fields show six decimals ("91.000000"), while the result card shows "91 m"                 |

## 5. Report

Reply with this table, filled in, plus the screenshots. Never put a password in it. "Matches" is **yes** when a "Yes" step passed, or a "No" or "Partly" step really was missing. It is **no** otherwise: that is a finding.

### Run of 23 Dec 2026

**This run used the old limits** (roll 15 and 20, lot 16), so its figures differ from the steps above: roll 3 had nine holes (22.8) and the lot average was 13.5. The new figures are worked out; the walk has not been repeated.

On `main` at `2e9d5fab`, on a fresh local database, with the production build of the web app in Chromium, driven by a script that clicked the screens. P2, and the rolls of P4, went through the API, because no web screen does them. The passwords of P0 were read from the server's answer, because the screen doesn't show them. The field app was not run.

| Step  | Pass / Fail / Skipped        | What you saw                                                                                                                                                                                       | Matches |
| ----- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| W1    | Partly                       | Production build works; the development server fails on the inbound board                                                                                                                          | yes     |
| P0    | Fail                         | Users saved; no temporary password on the screen                                                                                                                                                   | yes     |
| P1    | Pass                         | Order previewed "Ready" and committed                                                                                                                                                              | yes     |
| P2    | Not run on a screen          | No screen; done through the API                                                                                                                                                                    | yes     |
| P3    | Fail as buyer, pass as owner | "Missing permission purchasing.expected-receipt.edit."                                                                                                                                             | yes     |
| P4    | Partly                       | Counted on the screen; rolls recorded through the API                                                                                                                                              | yes     |
| R1–R2 | Pass                         | `GRN-00001`, `INSP-00001`, "Handling units: 3", Ready to inspect                                                                                                                                   | yes     |
| S1–S4 | Pass                         | Default standard chosen; "Inspected 0 of 3"; the clerk sees no Start                                                                                                                               | yes     |
| C1–C7 | Pass                         | 8.9, 8.9 and 22.8                                                                                                                                                                                  | yes     |
| F1    | Pass                         | "Finish every unit with results before finishing the lot."                                                                                                                                         | yes     |
| F2    | **Fail**                     | The lot was finished; the dialog said "Not saved. Check the connection and try again." A second press said "This command id was already used with different content." Seen on both lots of the run | yes     |
| D1–D3 | Pass                         | Average 13.5; "Partly released"                                                                                                                                                                    | yes     |
| V1–V3 | Pass                         | Two rolls available, one blocked; one `status_change` with 3 lines                                                                                                                                 | yes     |
| N1–N7 | Skipped                      | Not built, as listed                                                                                                                                                                               | yes     |
| U1–U3 | Seen                         | As listed                                                                                                                                                                                          | yes     |

## 6. What the run found

Nothing was fixed here (#965 leaves fixes to new issues).

1. **Finishing the lot looks like a failure.** The server finishes it, but the web client refuses the answer's shape and says "Not saved" ([#1031](https://github.com/aiagentechx-pvt-ltd/loomtiq/issues/1031)).
2. **The temporary password never shows** after a user is made or a password is reset, so a new user can't sign in ([#1027](https://github.com/aiagentechx-pvt-ltd/loomtiq/issues/1027)).
3. **The seeded buyer can't import a packing list**, and the refused import leaves a hidden draft that uses up the order's open quantity ([#1033](https://github.com/aiagentechx-pvt-ltd/loomtiq/issues/1033)).
4. **`pnpm serve:web` misses four aliases** ([#1026](https://github.com/aiagentechx-pvt-ltd/loomtiq/pull/1026) adds them), **and `pnpm db:up` fails on a new volume** with the `postgres:18` image ([#1034](https://github.com/aiagentechx-pvt-ltd/loomtiq/issues/1034)).
5. **Rolls can't be received on the web app,** and the seed has no item to put on them ([#1035](https://github.com/aiagentechx-pvt-ltd/loomtiq/issues/1035)).

## 7. Checks for whoever updates this script

- **TC1:** for each "Yes" row, open the cited file or test and check that it still says so.
- **TC2:** walk the script on a freshly seeded demo and replace the run in §5.
