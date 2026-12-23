# DEMO-CHECK: Walk of finishing to dispatch, from the finished carton to the gate

A script a person follows in the browser on a seeded demo. It is a **test run, not a coding task**. It starts from cartons that leave finishing and stops when the guard lets the vehicle out.

**Update this file when a step gets built or fixed:** change its "Built today" cell, with the new evidence. Every "Yes" names a route, a screen or a test that exists on the branch. A "Partly" or "No" row says what is missing.

| Field        | Value                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Goal         | Walk finished goods from receipt to gate-out and see at once which steps work, which need a task and which are not planned                                                            |
| Where        | http://localhost:4200 (web). The API (port 3000) and IAM (port 3100) are running. Until #1026 is merged, `pnpm serve:web` cannot open these pages: serve the production build instead |
| Data         | A demo seeded by the steps in [the API README](../../../products/loomtiq/apps/api/README.md), "Demo seed and reset"                                                                   |
| Who signs in | Users made on the Users screen, one per role (§2). **Never write a password in the report, a screenshot or a chat**                                                                   |
| Time         | About 20 minutes                                                                                                                                                                      |
| Output       | The report in §5, plus a screenshot at every step marked 📸                                                                                                                           |

## 1. Rules for this run

1. **Change nothing except through the screens.** Don't edit code, run database commands or restart servers during the run.
2. **A step marked "No" or "Partly" is skipped or stopped at the part that is not built. Write "Skip, and record it as not built". It is not a bug.**
3. **Do each step once.** If a button seems to do nothing, wait 5 seconds and take a screenshot before trying again.
4. **Record what you see, word for word:** error messages, DSP-… and GP-… numbers, quantities, status labels.
5. If a step marked "Yes" fails, **stop there** and finish the report. Don't work around it.
6. Names are examples; no real person, client or supplier is in the data.

## 2. The demo data and the roles

Made by the seed (`products/loomtiq/apps/api/src/demo/seed-data.ts`, `demoFinishedGoods`):

- **Places:** Finished goods store (`FG-01`) and Finished goods overflow (`FG-02`), both storage.
- **Item:** `TEE-CREW-01`, sizes M and L, kept in handling units.
- **Stock at `FG-01`:** cartons `CTN-0001` (M, 24), `CTN-0002` (M, 24), `CTN-0003` (L, 12 left) and **12 loose pieces** (L). No screen unpacks a carton (row N7), so the walk takes 12 loose pieces, not 20.
- **Number series:** `DSP-…` for dispatches; `GP-…` for gate passes, shared with inbound.

| Role (code)                                   | Sign in as it for | Keys it holds                                                                                            |
| --------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------- |
| Finishing supervisor (`finishing-supervisor`) | Steps F, S, L     | production save, stock and ledger view, pack save                                                        |
| Dispatch clerk (`dispatch-clerk`)             | Steps D, P, X     | dispatch view and save, stock view                                                                       |
| Gate guard (`gate-guard`)                     | Steps G, X3       | gate visits, dispatch view, gate-out save, ship save (gate-out posts the stock under the guard's rights) |

## 3. The flow

Menu names are the ones in the app today: **Inventory → Finished goods**, **Inventory → Dispatches**, **Inventory → Stock explorer**, **Inventory → Movements**, **Warehouse · GRN → Dispatch gate-out**.

### U. Users (owner)

| Step | Do                                                                                        | Expected                                                 | Built today                                                                                                                                                                                                                                                                     | If not built                         |
| ---- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| U1   | Open **Administration → Users**. Make three users, one for each role of §2, at the branch | Three users; a temporary password is shown once for each | **Partly.** The users and roles are made (`administration/users`; `demoRoles` in `seed-data.ts`; test `FGD-T14 TC3`). **The temporary password never appears**, on create or on reset: `readIssued` in `core/access/ui/http-admin-api.ts` clones a response already read. #1027 | Stop and report until #1027 is fixed |

### F. Receive finished goods (finishing supervisor)

| Step | Do                                                                                                                                                                                               | Expected                      | Built today                                                                                                                                                                         | If not built    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| F1   | **Inventory → Finished goods**. Job `JOB-0042`, item `TEE-CREW-01`, variant M, quantity 24, place `FG-01`, handling unit `CTN-0101`, parent `PLT-0001`. Press Enter after each code. **Receive** | "Finished goods received." 📸 | **Yes.** Route `inventory/finished-goods` (`shipping-routes.ts`); `finished-goods-screen.tsx`; `POST /v1/inventory/movements/production-report`; tests `FGD-T04 TC1`, `FGD-T04 TC7` | Stop and report |
| F2   | **Receive more**, until 12 cartons are in: `CTN-0101` to `CTN-0106` in M, `CTN-0107` to `CTN-0112` in L, two on each pallet `PLT-0001` to `PLT-0006`                                             | Twelve receipts, all posted   | **Yes.** One carton per receipt; the form starts empty each time, so the job, item and place are typed again. Test `FGD-T04 TC4` (a new id after Receive more)                      | Stop and report |

### S. See the stock (finishing supervisor)

| Step | Do                                              | Expected                                                   | Built today                                                                                                                                                                                                                                              | If not built                     |
| ---- | ----------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| S1   | **Inventory → Stock explorer**                  | Each carton on its own line: 24 pcs, `FG-01`, Available 📸 | **Yes.** Route `inventory/stock`; `stock-line-panel.tsx`                                                                                                                                                                                                 | Stop and report                  |
| S2   | Choose the `CTN-0101` line and read its history | One `production` entry naming `JOB-0042` 📸                | **Yes.** `stock-detail.tsx`                                                                                                                                                                                                                              | Continue                         |
| S3   | Open the unit page of `PLT-0001`                | The pallet with its two cartons                            | **No, on the web.** No route shows a unit, and the stock panel names the carton but not its pallet. The read exists (`GET` handling unit, used by the dispatch form); the field app has a card (`products/loomtiq/apps/mobile/src/lookup/unit-card.tsx`) | Skip, and record it as not built |

### D. Create the dispatch (dispatch clerk)

| Step | Do                                                                                                | Expected                                                                                                                    | Built today                                                                                                                                                                                                                                       | If not built    |
| ---- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| D1   | **Inventory → Dispatches → New dispatch**. Press **Create dispatch** on the empty form            | Each required field says in plain words what is missing                                                                     | **Partly.** The send is stopped and each field is marked, but the words are the validator's: "Too small: expected string to have >=1 characters". #1029                                                                                           | Continue        |
| D2   | Fill vehicle, driver, customer "Demo Retail", reference "PO-7781". Scan `PLT-0001` and `CTN-0001` | Two units, with their items and pieces: 48 and 24 📸                                                                        | **Partly.** Both units are added (test `FGD-T11 TC1`). The pallet's items and pieces are blank and the total reads 24, not 72, because the unit read returns only what a unit holds directly (`handlingUnitViewSchema.contents`). Listed in #1026 | Continue        |
| D3   | Choose place `FG-01`; type 20 at the loose L pieces, then 12                                      | 20 is refused on its row: "More than the 12 pcs available." 12 is accepted                                                  | **Yes.** Tests `FGD-T11 TC2`, `FGD-T11 TC4`                                                                                                                                                                                                       | Stop and report |
| D4   | **Create dispatch**                                                                               | The documents of `DSP-00001` open, with pass `GP-00001` 📸                                                                  | **Yes.** `POST /v1/shipping/dispatches`; tests `FGD-T06 TC1`, `FGD-T15 TC3`                                                                                                                                                                       | Stop and report |
| D5   | Make another dispatch for `CTN-0001`, then for `CTN-0101` (it sits on `PLT-0001`)                 | Both refused on the unit's row with `stock_on_other_dispatches`: "Dispatches not yet gated out already take this stock." 📸 | **Yes.** Tests `FGD-T06 TC2`, `FGD-T11 TC5`                                                                                                                                                                                                       | Stop and report |

### P. Print (dispatch clerk)

| Step | Do                                           | Expected                                           | Built today                                                                                                                                                                              | If not built |
| ---- | -------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| P1   | On `DSP-00001`, **Dispatch note**, **Print** | One A4 page: units with their lines and totals 📸  | **Partly.** The content is right (test `FGD-T12 TC2`). The print has **two pages**: the first holds only the app's tabs. #1028                                                           | Continue     |
| P2   | **Gate pass**, **Print**                     | One A4 page with the QR 📸                         | **Partly.** The content is right and the printed QR decodes to the pass code (test `FGD-T12 TC1`). Same extra page, #1028. Each line shows its variant after the item (test `#1043 TC1`) | Continue     |
| P3   | **Picking list**, **Print**                  | One A4 page, in place order, a box on each line 📸 | **Partly.** The content is right (test `FGD-T12 TC3`). Same extra page, #1028                                                                                                            | Continue     |

### G. Gate-out (gate guard)

| Step | Do                                                                                | Expected                                                                      | Built today                                                                                                                                          | If not built    |
| ---- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| G1   | **Warehouse · GRN → Dispatch gate-out**. Type a code no pass has                  | "No dispatch has this pass or number"                                         | **Yes.** Test `FGD-T13 TC2`                                                                                                                          | Continue        |
| G2   | Scan the QR of the printed pass with a keyboard-style scanner, or type `GP-00001` | "Gate pass GP-00001 verified", with vehicle, driver, seal, units and lines 📸 | **Yes.** `GET /v1/shipping/dispatches/lookup`; test `FGD-T13 TC1`                                                                                    | Stop and report |
| G3   | Check the vehicle by eye. **Confirm gate-out**                                    | The card turns **Shipped**, with the time 📸                                  | **Yes.** `POST /v1/shipping/dispatches/gate-out`; tests `FGD-T07 TC1`, `FGD-T14 TC1`. The time shows in UTC, not the branch's zone (listed in #1026) | Stop and report |
| G4   | Reload and scan the same pass                                                     | "Already through the gate at …", and no button                                | **Yes.** Test `FGD-T13 TC2`                                                                                                                          | Stop and report |

### L. The ledger and the rest (finishing supervisor)

| Step | Do                                                         | Expected                                                                                                     | Built today                 | If not built    |
| ---- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------- | --------------- |
| L1   | **Inventory → Movements**. Open the entries of `DSP-00001` | Two `ship` entries: one with the 3 carton lines, one with the loose line, from `FG-01` to customer 📸        | **Yes.** Test `FGD-T14 TC1` | Stop and report |
| L2   | **Inventory → Stock explorer**                             | `PLT-0001`'s cartons, `CTN-0001` and the loose line are gone; `FG-01` holds the other 12 cartons, 276 pcs 📸 | **Yes.** Test `FGD-T14 TC1` | Stop and report |

### X. Cancel (dispatch clerk, then guard)

The issue listed cancel as not built. #980 built it.

| Step | Do                                                                     | Expected                                                                                      | Built today                            | If not built    |
| ---- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------- | --------------- |
| X1   | Make a dispatch for `CTN-0002`. On the board press **Cancel dispatch** | A dialog asks for a reason, with **Keep dispatch** and **Cancel dispatch**                    | **Yes.** Tests `#980 TC1`, `#1018 TC1` | Stop and report |
| X2   | Give a reason and confirm                                              | The dispatch reads **Cancelled**; its stock is free                                           | **Yes.** Test `#980 TC1`               | Stop and report |
| X3   | As the guard, scan its pass                                            | "This dispatch was cancelled. Do not let the vehicle through on this pass.", and no button 📸 | **Yes.** Test `#980 TC4`               | Stop and report |

### N. Not planned or not built

| Step | Look for                                                        | Built today                                                                                                  |
| ---- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| N1   | Finished goods held for a final check                           | **No** (task T24). The receipt always sends `status: 'available'` (`use-receive-finished-goods.ts`)          |
| N2   | A reservation when a dispatch is made                           | **No.** Create only counts other ready dispatches; gate-out makes the hard check (`core/shipping/README.md`) |
| N3   | A customer master                                               | **No.** Customer and reference are text                                                                      |
| N4   | Approvals                                                       | **No.** The gate pass prints "Approved by: ____"                                                             |
| N5   | A gate visit for the empty vehicle coming in                    | **No.** Gate-out is a dispatch command, not a gate visit                                                     |
| N6   | Editing a dispatch; returns                                     | **No.** Cancel it and make a new one. No return screen or route in `core/shipping`                           |
| N7   | Packing or unpacking a carton                                   | **No screen.** The supervisor holds `inventory.pack.save` and the command exists (`unpackCommand`)           |
| N8   | Scanning with a camera or in the field app                      | **No.** The field app has no dispatch screen; the web takes a keyboard-style scanner                         |
| N9   | Carton codes numbered for you, and carton labels from this flow | **No.** The carton and pallet codes are typed                                                                |

## 4. Also look at

| #   | Check                                         | Expected                                                                              |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------- |
| C1  | The dispatch clerk types `/shipping/gate-out` | "No access", `AUTH-005`                                                               |
| C2  | The gate guard opens **Dispatches**           | No **New dispatch** button. Today it shows and leads to "No access" (listed in #1026) |

## 5. Report

Reply with this table, filled in, plus the screenshots. Never put a password in it.

| Step  | Pass / Fail / Skipped | What you saw (exact text, numbers) | Matches the table above (yes or no) |
| ----- | --------------------- | ---------------------------------- | ----------------------------------- |
| U1    |                       |                                    |                                     |
| F1–F2 |                       |                                    |                                     |
| S1–S3 |                       |                                    |                                     |
| D1–D5 |                       |                                    |                                     |
| P1–P3 |                       |                                    |                                     |
| G1–G4 |                       |                                    |                                     |
| L1–L2 |                       |                                    |                                     |
| X1–X3 |                       |                                    |                                     |
| N1–N9 |                       |                                    |                                     |
| C1–C2 |                       |                                    |                                     |

### Dry run, 23 Dec 2026

Main at `2e9d5faf`, a fresh database and seed, the production web build in Chromium, driven by a script. Rule 5 was set aside at U1: the walk went on with the passwords read from the browser's own network response, so the later steps could be checked.

| Step       | Result   | What was seen                                                                                                                                               |
| ---------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U1         | **Fail** | Users made; no temporary password shown on create or on reset. Page error: "Failed to execute 'clone' on 'Response': Response body is already used" (#1027) |
| F1, F2     | Pass     | 12 receipts, each "Finished goods received."                                                                                                                |
| S1, S2     | Pass     | 24 pcs, `FG-01`, Available; history `JOB-0042`                                                                                                              |
| S3         | Skipped  | Not built on the web. The field app card was not run (no emulator)                                                                                          |
| D1         | **Fail** | "Too small: expected string to have >=1 characters" (#1029)                                                                                                 |
| D2         | **Fail** | `PLT-0001` blank; "Total (2) 24 pcs" (#1026, finding 1)                                                                                                     |
| D3, D4     | Pass     | "More than the 12 pcs available."; then `DSP-00001`, `GP-00001`, 84 pcs in 4 lines                                                                          |
| D5         | Pass     | Both refused, `stock_on_other_dispatches`                                                                                                                   |
| P1, P2, P3 | **Fail** | Content right; two A4 pages, the first with only the app's tabs (#1028). QR read back from the PDF: the pass code                                           |
| G1 to G4   | Pass     | Found by number and by QR text; "Shipped at 23 Dec 2026, 05:30" (UTC); then "Already through the gate"                                                      |
| L1, L2     | Pass     | Two `ship` entries (3 lines and 1 line), `DSP-00001`; 12 cartons left, 276 pcs                                                                              |
| X1 to X3   | Pass     | `DSP-00002` Cancelled; `GP-00002` refused at the gate                                                                                                       |
| N1 to N9   | Skipped  | Not built; read from the code                                                                                                                               |
| C1         | Pass     | `AUTH-005`                                                                                                                                                  |
| C2         | **Fail** | The button shows for the guard (#1026, finding 2)                                                                                                           |

**Not run:** a printer, a camera or a hand scanner, the field app, and a comparison with the mockups (done under #466).

## 6. Checks for whoever updates this script

- **TC1:** for each "Yes" row, open the cited file or find the test by its name: `git grep -n "FGD-T13 TC2"`.
- **TC2:** walk it again on a fresh seed after #1026, #1027, #1028 or #1029 is merged, and change the rows it fixes.
