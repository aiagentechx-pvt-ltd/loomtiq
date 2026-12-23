# DEMO-CHECK: Walk of the supplier portal

A script a person follows in the browser on a seeded demo. It is a **test run, not a coding task**. It walks the supplier portal of [ADR-0031](../../decisions/0031-supplier-portal.md): a buyer invites a person at a supplier, that person signs in, sends a packing list, issues and prints the gate pass, and is refused everything else; the buyer then sees the shipment on the inbound board.

**Update this file when a step gets built:** change its "Built today" cell, with the new evidence. Every "Yes" names a route, a screen or a test that exists on the branch. A "Partly" or "No" row says what is missing.

| Field        | Value                                                                                                                                                                                               |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Goal         | Walk the supplier portal on a seeded demo and see at once which steps work, which need a task and which are not planned                                                                             |
| Where        | http://localhost:4200 (web). The API (port 3000) and IAM (port 3100) are running                                                                                                                    |
| Data         | A demo seeded by the steps in [the API README](../../../products/loomtiq/apps/api/README.md), "Demo seed and reset", **after SUP-H01 was merged**; read its "Supplier portal" section first         |
| Who signs in | The owner, a buyer made on the Users screen, and two supplier users invited in step I. **The operator types each temporary password. Never write a password in the report, a screenshot or a chat** |
| Time         | About 30 minutes                                                                                                                                                                                    |
| Output       | The report in §5, plus a screenshot at every step marked 📸                                                                                                                                         |

## 1. Rules for this run

1. **Change nothing except through the screens.** Don't edit code, run database commands or restart servers during the run.
2. **A step marked "Not built" or "Partly" is skipped or stopped at the part that is not built. Write "Skip, and record it as not built". It is not a bug.**
3. **Do each step once.** If a button seems to do nothing, wait 5 seconds and take a screenshot before trying again.
4. **Record what you see, word for word:** error messages, ER-… and GP-… numbers, status labels, refusal codes in alerts.
5. If a step marked "Yes" fails, **stop there** and finish the report. Don't work around it.
6. Names are examples from the seed; no real person, client or supplier is in the data.

## 2. The demo data and the roles

Made by the seed (`products/loomtiq/apps/api/src/demo/seed-data.ts`):

- **Suppliers:** `SUP-BG-01`, `SUP-BG-02` and `SUP-BG-03`, all active, in master data (`demoSuppliers`).
- **The open order for `SUP-BG-02`** (`demoOpenPurchaseOrder`): three lines, `FAB-WOV-01` 60, `BTN-SHELL-01` 300 and `LBL-CARE-01` 500, at the demo branch `SAVAR-1`, with no expected receipt yet.
- **`SUP-BG-01`'s four orders**, each already covered by an expected receipt the buyer made. Three are not received, so their lines are still open; the seed received the fourth, three rolls of `FAB-TWL-01`.
- **Number series:** `ER-{seq:5}` for expected receipts and `GP-{seq:5}` for gate passes (`NUMBER_SERIES`).
- **No supplier users.** The seed makes roles only; step I makes the two supplier users.
- **The roles of this flow:**

| Role (code)                             | Sign in as it for   | Keys it holds                                                                                                                                   |
| --------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Buyer (`buyer`)                         | Steps I, R          | purchase-order view, save and approve; expected-receipt view and save; gate-pass save; **`access.supplier-users.save`** (invite supplier users) |
| Supplier dispatch (`supplier-dispatch`) | Steps S, T, P, G, X | exactly purchasing's `supplierRoleKeys`: the two supplier-portal keys, expected-receipt save and edit, gate-pass save                           |

## 3. The flow

Menu names are the ones in the app today: **Administration → Users**, **Administration → Invite supplier user**, **Warehouse · GRN → Inbound control tower** and **Warehouse · GRN → Gate entry** for the buyer, and the **Supplier portal** group for a supplier user.

### B. Before the walk (owner)

| Step | Do                                                                                                 | Expected                                                                | Built today                                                                                                                                                                                        | If not built |
| ---- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| B1   | As the owner, open **Administration → Users** and make one user with the `buyer` role at `SAVAR-1` | A buyer user                                                            | **Yes.** Route `administration/users` in `products/loomtiq/apps/web/src/modules/registry.ts`; role `buyer` in `seed-data.ts` with `access.supplier-users.save` (test `#296 TC1` in `seed.spec.ts`) |              |
| B2   | Sign in as the buyer. Open **Warehouse · GRN → Inbound control tower**                             | `SUP-BG-02`'s order is not on the board yet: it has no expected receipt | **Yes.** Route `purchasing/inbound` in `registry.ts`; the board lists expected receipts only (`read-board.ts`)                                                                                     |              |

### I. Invite the supplier users (buyer)

| Step | Do                                                                                                                                                                                              | Expected                                                                                            | Built today                                                                                                                                                                                                                                                                                                                                                                                                                                  | If not built                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| I1   | **Administration → Invite supplier user**. Supplier `SUP-BG-02`, login `SUP-BG-02.dispatch`, a name, role `supplier-dispatch`, branch `SAVAR-1` (default), the identity check. Press **Invite** | The temporary password, shown once, with Copy and a warning. 📸 (cover the password)                | **Partly.** Route `administration/supplier-invite` (`access.supplier-users.save`) in `registry.ts`; `SupplierInviteDialog` in `core/access/ui/supplier-invite-dialog.tsx`; route `POST /v1/access/supplier-users` (`core/access/api/supplier-users.controller.ts`); tests `SUP-A04 TC1`, `SUP-W04 TC1`. The supplier list shows only suppliers with an open order line at the active branch, so both `SUP-BG-02` and `SUP-BG-01` appear here | Stop and report if a supplier is missing |
| I2   | Press **Invite** again with the same form                                                                                                                                                       | "This person was invited before. The password was shown then and is not stored."                    | **Yes.** Tests `SUP-A04 TC3` (same command, no second login), `SUP-W04 TC3`                                                                                                                                                                                                                                                                                                                                                                  |                                          |
| I3   | Try the login `dispatch` (no supplier code)                                                                                                                                                     | At **Login ID**: "A supplier login starts with the supplier code and a dot, such as SUP-0001.asha." | **Yes.** Refusal `login_id_needs_supplier_code`; tests `SUP-A04 TC2`, `SUP-W04 TC2`                                                                                                                                                                                                                                                                                                                                                          |                                          |
| I4   | Invite a second user: supplier `SUP-BG-01`, login `SUP-BG-01.dispatch`, the same role and branch                                                                                                | A second temporary password                                                                         | **Yes.** As I1                                                                                                                                                                                                                                                                                                                                                                                                                               |                                          |
| I5   | Look for **Reset password** from the invite page                                                                                                                                                | A way to give a supplier user a new password                                                        | **Partly.** The repeat message points to Reset password on the Users screen, which is corporate-only, so a branch-level buyer cannot reach it                                                                                                                                                                                                                                                                                                | Record it                                |

### S. Sign in as the supplier (`SUP-BG-02.dispatch`)

| Step | Do                                                                                                            | Expected                                                                                                                                               | Built today                                                                                                                                                                                                              | If not built |
| ---- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| S1   | Sign out. Sign in at the same address as `SUP-BG-02.dispatch` with the temporary password; set a new password | The forced password change, then the portal                                                                                                            | **Yes.** The same IAM sign-in and first change as staff (ADR-0031 D2); supplier sign-in without the Workforce check: tests `SUP-A02 TC1`, `SUP-A02 TC2`                                                                  |              |
| S2   | Look at the frame                                                                                             | `/` opens `/purchasing/supplier`; the header shows the supplier's name and code; the menu has only the **Supplier portal** group; ink top and rail. 📸 | **Yes.** `products/loomtiq/apps/web/src/shell/party-frame.ts`, `party-layout.tsx`; routes in `modules/supplier-routes.ts`; tests `SUP-W03 TC1` (header, start, nav group, colours), `SUP-A02 TC3` (portal menus only)    |              |
| S3   | Read the home                                                                                                 | Tiles **Open orders** 1 and **Shipments without a gate pass** 0; one order for `SUP-BG-02` with 3 lines, 3 open; no shipments. 📸                      | **Yes.** `SupplierHomeScreen` (`core/purchasing/ui/supplier-home-screen.tsx`); route `GET /v1/purchasing/supplier-portal/home`; tests `SUP-U03 TC1`, `SUP-W01 TC1`, `SUP-H01 TC2` (home shows only the supplier's order) |              |

### T. Template and P. Packing list (supplier)

| Step | Do                                                                    | Expected                                                                                                   | Built today                                                                                                                                                                                | If not built |
| ---- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| T1   | Press **New packing list**. Look at the steps bar and the form        | Steps Download template · Upload · Check · Submit · Gate pass, with Upload current; **no supplier picker** | **Yes.** `SupplierPackingListScreen` (`core/purchasing/ui/supplier-packing-list-screen.tsx`); tests `SUP-W02 TC1` (five steps, no picker), `SUP-W03 TC4` (New packing list opens the page) |              |
| T2   | Download the template and fill in packages for the open order's lines | A workbook for `SUP-BG-02`                                                                                 | **Yes.** Route `GET /v1/purchasing/supplier-portal/packing-lists/template`; tests `SUP-U04 TC1`, `SUP-U02 TC2` (another supplier refused before any read)                                  |              |
| P1   | Upload the filled file. Read the preview                              | The rows, each ready or refused with its reason; **Check** is current                                      | **Yes.** Route `POST /v1/purchasing/supplier-portal/packing-lists/preview`; tests `SUP-H01 TC2` (preview then commit), `SUP-W02 TC4` (a refused row keeps Import disabled)                 |              |
| P2   | Submit                                                                | "Packing list ER-… submitted." and a **Gate pass** button; the steps bar moves to Gate pass. 📸            | **Yes.** Route `POST /v1/purchasing/supplier-portal/packing-lists`; the expected receipt records `submittedBy: supplier` (tests `SUP-U02 TC1`, `SUP-H01 TC2`)                              |              |

### G. Gate pass (supplier)

| Step | Do                                                  | Expected                                                            | Built today                                                                                                                                                                                                                                     | If not built                  |
| ---- | --------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| G1   | Press **Gate pass**. Fill vehicle and driver, issue | The sheet with `GP-…`, the crumb **Supplier portal**, and **Print** | **Yes.** `SupplierGatePassScreen` (`core/purchasing/ui/supplier-gate-pass-screen.tsx`); route `POST /v1/purchasing/supplier-portal/gate-passes`; tests `SUP-W02 TC3`, `SUP-H01 TC2` (the sheet records a supplier as the issuer), `SUP-U02 TC3` |                               |
| G2   | Press **Print**; look at the print preview          | The pass on A4 with no app frame. 📸                                | **Partly.** The gate-pass route owns its frame (`SUP-W03 TC3`, `SUP-W03 TC4`); the printed layout reuses the staff sheet. No automated test covers the A4 preview                                                                               | Record what the preview shows |
| G3   | Go back to the home                                 | **Shipments without a gate pass** 0; the shipment shows its `GP-…`  | **Yes.** Tests `SUP-U03 TC1` (a shipment with its gate pass), `SUP-W01 TC1`                                                                                                                                                                     |                               |

### X. What the supplier cannot reach

| Step | Do                                                                                               | Expected                                                            | Built today                                                                                                                                                                                                            | If not built |
| ---- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| X1   | Type `/purchasing/inbound` in the address bar                                                    | An access-denied page; the API refuses the board with 403           | **Yes.** The guard admits a supplier only to portal keys and marked self-service routes (`core/access/api/access.guard.ts`); tests `SUP-A03 TC1`, `SUP-A03 TC2`, `SUP-H01 TC2` (the inbound board is refused with 403) |              |
| X2   | Sign out. Sign in as `SUP-BG-01.dispatch` (set its password)                                     | Its own orders and shipments only; nothing of `SUP-BG-02`'s         | **Yes.** Row-level security in purchasing (`core/purchasing/infra/migrations/0020_party_scope.sql`); tests `SUP-U01 TC1`, `SUP-U03 TC2`, `SUP-H01 TC2` (the other supplier's home shows none of it)                    |              |
| X3   | Type the address of `SUP-BG-02`'s gate pass (`/purchasing/supplier/gate-pass/<id>` from step G1) | Not found; nothing of the pass shows                                | **Yes.** The other supplier's sheet answers 404 (`SUP-H01 TC2`); issuing it is refused (`SUP-U02 TC3`)                                                                                                                 |              |

### R. Back at the buyer

| Step | Do                                                                      | Expected                                                                                      | Built today                                                                                                                                            | If not built |
| ---- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| R1   | Sign in as the buyer. **Warehouse · GRN → Inbound control tower**       | The new `ER-…` for `SUP-BG-02` with its gate pass (recorded as submitted by the supplier). 📸 | **Yes.** The board reads every expected receipt for staff (`SUP-U01 TC4`); test `SUP-H01 TC2` (the staff buyer sees the expected receipt on the board) |              |
| R2   | At **Warehouse · GRN → Gate entry**, scan or type the pass code from G1 | The pass shows a verified card and fills vehicle and driver (no ticked checkbox)                              | **Yes.** Route `purchasing/gate` in `registry.ts`; test `#726 TC1` (`products/loomtiq/apps/web/src/modules/gate/gate-arrival-scan.spec.tsx`)        |              |

### N. Not planned or not built

| Step | Look for                                  | Expected if it existed                               | Built today                                                                                  | If not built |
| ---- | ----------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------ |
| N1   | Accepting or rejecting an order           | Accept and reject on the home                        | **No, by decision.** Not in this version (ADR-0031 D6)                                       | Skip         |
| N2   | Claims and the scorecard                  | Discrepancy claims the supplier answers; a scorecard | **No, by decision.** ADR-0031 D6; discrepancy tables are closed to suppliers (`SUP-U01 TC2`) | Skip         |
| N3   | Vehicle loading, labels and RFID          | Loading a vehicle, package labels, tags              | **No, by decision.** ADR-0031 D6                                                             | Skip         |
| N4   | SMS, PDF and the signed QR                | Messages, a PDF pass, a signed code                  | **No, by decision.** ADR-0031 D6                                                             | Skip         |
| N5   | Revision alerts, notifications and search | Alerts on order changes; a search box                | **No, by decision.** ADR-0031 D6                                                             | Skip         |
| N6   | The factory status of a delivery          | Where the shipment is at the client                  | **No, by decision.** ADR-0031 D6, Q14                                                        | Skip         |

## 4. Also look at

Note anything that looks broken, misaligned, cut off or in the wrong language. Don't change it.

| #   | Check                                                            | Expected                                                                                                              |
| --- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| U1  | The product name in the header for the supplier                  | The header shows the supplier's name and code; "Supplier portal" reaches only the product switcher (a kit change)     |
| U2  | The supplier changes **Layout and colours**, then signs in again | The choice is not kept for a supplier user (by design of SUP-W03)                                                     |
| U3  | The invite dialog's branches and its result buttons              | Branches are checkboxes, the result shows Cancel and Close (the kit has no chip multi-select or single-button dialog) |
| U4  | The **When** field of the identity check                         | A text field with the format in its hint; an impossible date is refused, not shifted (`SUP-W04 TC2`)                  |
| U5  | The browser's network panel as a supplier                        | No call to `/auth/financial-years` (skipped for suppliers); refused label reads cause no message                      |

## 5. Report

Reply with this table, filled in, plus the screenshots. Never put a password in it.

| Step  | Pass / Fail / Skipped | What you saw (exact text, numbers) | Matches the table above (yes or no) |
| ----- | --------------------- | ---------------------------------- | ----------------------------------- |
| B1–B2 |                       |                                    |                                     |
| I1–I5 |                       | Refusal text for I3:               |                                     |
| S1–S3 |                       | Tile values:                       |                                     |
| T1–T2 |                       |                                    |                                     |
| P1–P2 |                       | Expected receipt number:           |                                     |
| G1–G3 |                       | Gate pass number:                  |                                     |
| X1–X3 |                       |                                    |                                     |
| R1–R2 |                       |                                    |                                     |
| N1–N6 |                       |                                    |                                     |
| U1–U5 |                       |                                    |                                     |

"Matches the table above" is **yes** when a "Yes" step passed, or a "No" or "Partly" step really was missing. It is **no** when a "Yes" step failed, or a "No" step turned out to work: that is a finding.

Then list: **blocking problems** (step and exact error text), **wrong results**, **look and feel**, **console errors**, and **steps marked not built that you skipped**. Don't fix anything.

## 6. Checks for whoever updates this script

- **TC1:** for each "Yes" row, open the cited file and name the line. For a test name, run `git grep -n "<name>"`.
- **TC2:** one dry run on a seeded local demo (`pnpm demo:reset`, then the README steps). Paste the filled report. _Not yet run: the owner or planner fills §5 and pastes it here._

### Dry-run report (to be pasted)

| Step | Pass / Fail / Skipped | What you saw | Matches the table above |
| ---- | --------------------- | ------------ | ----------------------- |
|      |                       |              |                         |
