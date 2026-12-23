# DEMO-CHECK: Browser click-through of the client demo

For the longer walk with quarantine, three roles and put-away, with each step marked built or not built, use [DEMO-CHECK-inbound-flow.md](DEMO-CHECK-inbound-flow.md).

Written by Claude Code (planner), 3 Dec 2026, for **Antigravity** (or a person) to run in a browser. It's a **test run, not a coding task**: it checks the demo flow end to end through the real screens before the demo is exported and deployed.

| Field | Value |
| --- | --- |
| Goal | Prove the demo works through the screens: a goods receipt is confirmed; stock that needs inspection shows "QC pending" and opens an inspection request; releasing it makes the stock "Available"; stock that needs no inspection is available at once |
| Where | http://localhost:4200 (web app). The API (port 3000) and IAM (port 3100) must already be running |
| Who signs in | The demo user. **Ask the owner to sign in for you,** or use the browser session that is already signed in. Never read, print or copy passwords or `.env` files |
| Time | About 10 minutes |
| Output | The report in §6, plus a screenshot at every step marked 📸 |

## 1. Rules for this run

1. **Don't change anything except through the screens.** Don't edit code, run database commands, restart servers, run `pnpm` scripts or reset the demo data.
2. **Don't start, stop or restart anything on ports 3000, 3100 or 4200.** If a server is down, stop and report it.
3. **Do each step once.** If a button seems to do nothing, wait 5 seconds and take a screenshot before trying again. A confirm or release done twice is a finding, not something to tidy up.
4. **Record what you see, word for word**, especially error messages, numbers (GRN-…, INSP-…) and status labels.
5. If something fails, **stop at that step**: finish the report with what you saw. Don't try to work around it.

## 2. Before you start (pre-checks)

| # | Check | Expected | 📸 |
| --- | --- | --- | --- |
| P1 | Open http://localhost:4200 | The loomtiq app loads: a header, a side menu and the My Home page. Not a blank page or "Cannot GET" | 📸 |
| P2 | You're signed in | The header shows the user's name. If you see a sign-in page, ask the owner to sign in | |
| P3 | The branch in the header | It names the demo branch (for example "Savar plant"). Don't change it | |

## 3. The demo data (from the demo seed)

You should find this data; don't create it.

- **Supplier:** Chittagong Trim Supply (`SUP-BG-01`).
- **Places:** Receiving dock (`RCV-01`), Quarantine bay (`QUA-01`) and Store A1 (`STO-A1`).
- **Roles:** Receiving clerk, Quality inspector and Storekeeper. The seed makes no users: add them on the Users screen.
- **Two purchase orders, each with one expected receipt (`ER-00001`, `ER-00002`):**

| Purchase order note | Item | Code | Quantity | Unit | Needs inspection |
| --- | --- | --- | --- | --- | --- |
| Trim for Savar cutting | Cotton woven fabric | `FAB-WOV-01` | 100 | metre (MTR) | **Yes** |
| | Shell button 14L | `BTN-SHELL-01` | 500 | piece | No |
| | Nylon zip 20 cm | `ZIP-NYL-01` | 200 | piece | No |
| Thread and labels | Polyester sewing thread | `THR-POLY-01` | 50 | piece | **Yes** |
| | Care label | `LBL-CARE-01` | 1000 | piece | No |

Which purchase order became `ER-00001` and which `ER-00002` depends on the seed order. Note the lines you actually see in step A3.

## 4. The flow

### A. Receive the goods (Purchasing)

| # | Do | Expected | 📸 |
| --- | --- | --- | --- |
| A1 | Side menu: **Purchasing → Inbound** (or press **Ctrl+K**, type "Inbound", press Enter) | The inbound board lists expected receipts, including **ER-00002**, at the stage "Expected" | 📸 |
| A2 | Open **ER-00002** (click its number) | The receiving screen opens with the heading **ER-00002 · {supplier}**. The breadcrumb ends in "ER-00002", not a long id. There is one page heading | 📸 |
| A3 | Read the screen without changing anything | The heading names the supplier (Chittagong Trim Supply); the line under it shows the purchase order and the expected total. The **Lines** table lists each item with **Expected**, **Counted**, **Location** and **Difference**. Write down every line: item, expected quantity and unit | 📸 |
| A4 | For every line, check **Counted** equals **Expected** (type the expected quantity if it's empty) and **Location** is **Receiving dock (RCV-01)** | Each line's **Difference** is zero or "Within". No "Needs approval" note appears | |
| A5 | Click **Save draft** | A confirmation that the draft is saved. No error | 📸 |
| A6 | Click **Review & confirm GRN**, then on the review page click **Confirm GRN** | The screen shows **"Confirmed as GRN-…"**. Write down the GRN number | 📸 |
| A7 | Go back to **Purchasing → Inbound** | ER-00002 has moved on from "Expected" (it shows as received or confirmed) | 📸 |

### B. Stock that waits for inspection (Inventory)

| # | Do | Expected | 📸 |
| --- | --- | --- | --- |
| B1 | Side menu: **Inventory → Stock explorer** | The stock explorer lists stock at the Receiving dock | 📸 |
| B2 | Find the item that **needs inspection** from your A3 list (fabric or thread) | Its state is **"QC pending"**, with the exact quantity and unit you counted (for example "100 MTR" or "50" pieces). It is not counted as available | 📸 |
| B3 | Find an item that **needs no inspection** (buttons, zips or care labels) | Its state is **"Received"** or **"Available"**, quantity exact | |
| B4 | Open the QC-pending line's detail, if the screen offers one | It shows the receipt movement with the GRN from A6 | 📸 |

### C. The inspection (Quality)

**The seed also leaves one request for `FAB-TWL-01` at `INS-01`** (#1035). This walk does not use it: follow the item you received.

| # | Do | Expected | 📸 |
| --- | --- | --- | --- |
| C1 | Side menu: **Quality → Inspections** | The inspector worklist shows **one request (INSP-…) for each line that needs inspection**, in the **Ready to inspect** column, with the item, the lot or GRN reference, and the quantity. Write down the INSP number | 📸 |
| C2 | Open the request for the QC-pending item | The **Lot … — result & disposition** screen opens. The subtitle shows the request number, supplier, item and lot quantity, and the header says **Decision needed**. The **Disposition** card has the **Release the lot** tile chosen and a **Release** button; **Reject the lot** is the other tile you can choose | 📸 |
| C3 | Click **Release** (the **Release the lot** tile is already chosen) | The screen shows **"Released"**. Opening it again says "This request has already been decided." | 📸 |

### D. Stock after release (Inventory)

| # | Do | Expected | 📸 |
| --- | --- | --- | --- |
| D1 | Side menu: **Inventory → Stock explorer** (reload the page) | The item from B2 is now **"Available"**, same quantity and unit. No "QC pending" line remains for it | 📸 |
| D2 | Choose that line; read its **History** in the stock line card | Two rows: the receipt (GRN-…) and the status change (the release) | 📸 |
| D3 | **Quality → Inspections** | The released request is no longer waiting (decided) | |

### E. Optional: the reject path

Only if `ER-00001` is still "Expected" on the inbound board. **Ask the owner first,** because this uses up the second receipt.

| # | Do | Expected | 📸 |
| --- | --- | --- | --- |
| E1 | Receive and confirm (**Review & confirm GRN**, then **Confirm GRN**) `ER-00001` as in A2 to A6 | Confirmed as a new GRN | 📸 |
| E2 | **Quality → Inspections**, open its request, choose the **Reject the lot** tile, enter a reason in **Reason for rejecting** (for example "Shade off standard"), click **Confirm reject** | The screen shows **"Rejected"** | 📸 |
| E3 | **Inventory → Stock** | That item shows the state **"Rejected"** (blocked), not available | 📸 |

## 5. Also look at (the new UI)

Note anything that looks broken, misaligned, cut off or in the wrong language. Don't change it.

| # | Check | Expected |
| --- | --- | --- |
| U1 | Press **Ctrl+K** anywhere | A "Search screens" dialog opens with the field focused. Typing "stock" lists the Stock screen; Enter opens it; Escape closes the dialog |
| U2 | The side menu | A tree of modules. Hovering a collapsed rail item shows a fly-out |
| U3 | **My Home**: move or resize a widget, then reload the page | The change may or may not stay. **Record which.** Saving preferences is a new server feature that may not be deployed to this server yet |
| U4 | Open a wrong address, for example http://localhost:4200/no-such-page | A "not found" page with a way back, not a blank page |
| U5 | Breadcrumbs on the receiving and inspection screens | They show document numbers (ER-…, INSP-…), never long ids |

## 6. Report

Reply with this table, filled in, plus the screenshots.

| Step | Pass / Fail / Skipped | What you saw (exact text, numbers) |
| --- | --- | --- |
| P1–P3 | | |
| A1–A7 | | GRN number: |
| B1–B4 | | Item and state: |
| C1–C3 | | INSP number: |
| D1–D3 | | |
| E1–E3 | | |
| U1–U5 | | |

Then list:
1. **Blocking problems:** anything that stopped the flow, with the step and the exact error text.
2. **Wrong results:** a step that worked but showed something other than "Expected" (wrong state, quantity, unit or number).
3. **Look and feel:** alignment, cut-off text, untranslated keys (text like `purchasing.receiving.x`), or anything that wouldn't look good in front of a client.
4. **Console errors:** if you can open the browser's developer tools, copy any red errors from the Console tab.

**Don't fix anything.** The report goes to Claude Code, which plans the fixes.
