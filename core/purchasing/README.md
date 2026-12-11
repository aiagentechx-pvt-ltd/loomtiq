# purchasing

Tier `core`. Postgres schema `purchasing.*`. Nx tags: `tier:core`, `module:purchasing`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/purchasing`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

- **Purchase order (PO):** what we ordered from one supplier, with lines.
- **Source document:** the order as another system numbered it (`oms` and `4500001`). One source makes one order per tenant; `importPurchaseOrderCommand` saves and confirms it in one call, and `purchaseOrderSourceCommandId` gives the command id every retry must send.
- **Expected receipt** (also a packing list or advance shipping notice, ASN): what the supplier says it is sending against PO lines. It may list declared handling units. It is optional.
- **Goods receipt note (GRN):** the record of what was counted at the dock.
- **Expected receipt lookup:** `readExpectedReceiptsByIds(tx, ids)` gives number, supplier id, status and branch id for the ids the caller's scope shows, in one query. An id that does not exist or is out of scope is absent. Gate uses it to check the receipts a guard names.
- **Void (expected receipt):** takes a draft or submitted expected receipt out of use, with a reason that is kept in the audit row. It leaves the inbound board. It is refused while a goods receipt that is not discarded names it.
- **Package:** one declared handling unit on an expected receipt line (see declared package). The expected receipt detail returns each with number (`label`), type, lot, quantity, weights and attributes, in insert order.
- **Package type:** a kind of pack the edition offers (a roll, a carton), with its words and the attributes a package of it carries. `ports.packageTypes()` supplies them and `GET package-types` serves them (empty when the pack has none). `declaredPackageRefusal(ports, { typeKey, attributes })` gives `package_type_unknown`, `package_attribute_missing` or `package_attribute_invalid` for a declared package, or nothing; the host wires `ports.checkPackageAttributes` to the same rules inventory uses, so they are not repeated here.
- **Declared package:** one package of an expected receipt line (`expected_receipt_unit`). On save, packages are checked (type, attributes, unit, decimals, mass weights, gross not below net, sum) and stored with a `package_code` from the `declared_package` series; `label` is the supplier's number. Attributes are checked against the type (`package_attribute_invalid` / `package_attribute_missing`), stored as typed rows with source `supplier`. Tables: `infra/declared-package-schema.ts`.
- **Unit decimals:** the most decimals a quantity in a unit may have, from the unit list (`ports.lookupUnits`, wired to `readUnitsByCodes`). A save of an expected receipt or a purchase order refuses a line with more (`too_many_decimals`) or with a unit the list does not know or has retired (`unit_unknown`). Trailing zeros pass; nothing is rounded.
- **Open order lines:** what a clerk picks from to record an expected receipt: lines of confirmed orders at the active branch with more ordered than confirmed goods receipts accepted. Each shows the open quantity, the quantity already on other draft or submitted expected receipts (not subtracted), and the unit's decimals from the unit list. A unit the list does not know or has retired refuses the read with `unit_unknown`; there is no default.
- **Packing list template:** an `.xlsx` download (`GET packing-lists/template?supplierId=`) with a Packages sheet (document number and date in a header block, one starter row per open line, edition attribute columns) and an Open lines sheet for reference. The file name carries the supplier code only.
- **Purchase order list:** `GET purchase-orders` lists orders in the caller's scope with search (order number or external id), supplier and status filters, and cursor paging. Each row carries receipt progress and source. Filtering by `receiptProgress` is not supported yet.
- **Purchase order import template:** a blank `.xlsx` download (`GET purchase-orders/import/template`) whose Orders sheet headers match the import contract in order, with codes, numbers, dates and quantities formatted as text.
- **Purchase order import preview:** `POST purchase-orders/import/preview` (multipart `file` + JSON `payload`) parses the upload, groups rows by order number, resolves supplier/item/unit codes, and returns ready or refused rows and orders. Nothing is written. An order whose source already exists is `already_arrived`. Rows of one order that disagree on supplier, date or currency are refused with `order_header_differs`. An `.xlsx` without an Orders sheet is read from its first sheet. Multer's size limit on the route is mapped to `order_file_too_large`.
- **Purchase order import commit:** `POST purchase-orders/import` re-runs the preview; any refused row refuses the file with `order_rows_refused` and writes nothing. Otherwise each order is imported with its derived command id (`created`, `replayed`, or `refused` with `purchase_order_already_arrived` when a race loses). One order's refusal does not undo the others.
- **Packing list preview:** `POST packing-lists/preview` (multipart `file` + JSON `payload`) parses the upload, matches each package row to an open order line at the active branch, and returns ready or refused rows. Nothing is written. The document number comes from the template header block (Q24). An `.xlsx` without a Packages sheet is read from its first sheet (headers on row 1). A retired unit on an open line refuses only the rows that match that line. Multer's size limit on the route is mapped to `packing_list_file_too_large`.
- **Packing list commit:** `POST packing-lists` re-runs the preview; when every row is ready it saves and submits one expected receipt (packages included) through the existing commands in two transactions. The command id is the one the preview derived. The same file again returns the stored result. Replace and one-live-document rules are PUR-T10d2.
- **Handling unit:** one physical pack that moves as a whole, such as a pallet, a box or a drum.
- **Tolerance:** the percent a counted quantity may differ from the open quantity before approval is needed (`domain/receipt-tolerance.ts`).
- **Accepted quantity:** the counted quantity less goods that are damaged, wrong, returned or claimed. It is what gets posted.
- **Draft (goods receipt):** the clerk's saved counts. It has no number and can be changed or discarded.
- **Confirm:** one transaction that checks the lines, issues the number, posts the accepted quantities through the inventory port, opens an inspection request for each line that landed on hold, and marks the receipt confirmed.
- **Unloading timer:** start, pause (with a reason), resume and complete, stored as append-only events on a draft goods receipt (`goods_receipt_unloading_event`). The state is worked out from the events in order (`domain/unloading-state.ts`). `workedSeconds` counts finished running stretches only, so it excludes paused time and nothing beyond the last event; the client adds the live part from `runningSince`.
- **Waiting charge:** what a vehicle's wait costs, kept once per gate visit in `goods_receipt_waiting_charge` (append-only) by the first goods receipt of the visit to be confirmed. It stores the gate-in and first unloading start, the seconds waited, and the terms used, so a later change of terms leaves it as it was. No row is made, and the confirm still succeeds, when the receipt has no expected receipt, the gate port finds no visit, the supplier has no terms at the branch, or no timer started on any non-discarded receipt of the visit. The gate arrival comes through `ports.findGateArrivals`.
- **Waiting:** the time from a vehicle's gate-in to the first unloading start of its visit, or to the host's clock while no unloading has started. `GET waiting-status` gives it per expected receipt with a visit, with the phase (`waiting`, `unloading`, or `unloaded` when every expected receipt of the visit has a confirmed goods receipt), the terms, and what it would cost as of `asOf`. The recorded charge is read on the goods receipt as `waitingCharge`.
- **Waiting panel:** on the receiving screen, under the unloading timer. While the receipt is open it shows `GET waiting-status` (the port's `waitingStatus`): waited as `HH:MM`, free time and the charge so far, or "No waiting terms for this supplier"; with no gate visit there is no panel. After confirm it shows the recorded `waitingCharge` of the receipt. A failed read shows an inline error and never blocks counting, save or confirm.
- **Free time / chargeable time:** free time is the minutes a supplier may wait at no cost; chargeable time is the whole minutes of waiting beyond it, never below zero.
- **Derived id:** the command id of a nested command, made from the outer command id and a purpose, so a retry sends the same ids.
- **Receipt photo:** an image attached to a goods receipt through `platform/files` (`attachToRecord`, record `purchasing` / `goods_receipt`). A discrepancy keeps its own list of photo ids in `goods_receipt_discrepancy_photo`; the read shows those on the discrepancy and the rest on the receipt.
- **Stage:** where an inbound document is: expected, unloading, in review or confirmed. The inbound board shows one row per expected receipt, or per goods receipt made without one.
- **Board tab:** Active (open stages), Next 7 days (open stages arriving from the business date through six days after it), or History (confirmed). Search matches expected receipt, purchase order and supplier document numbers; it does not cover supplier names yet.
- **Receiving:** counting what arrived against a purchase-order line, often seeded by an expected receipt.
- **Discrepancy:** a counted difference with a reason and a disposition (accept, return, claim, inspect). Damaged and wrong-item lines cannot be accepted.
- **Tolerance / needs approval:** a count beyond the over or under percent needs a second person with the approve permission (D31).
- **Business date:** today's date at the branch, a plain `YYYY-MM-DD`. The host supplies it with `businessDateOf`; this module never reads the clock for it.
- **Inbound summary:** the tile counts (expected today, overdue, unloading). They cover the same branches as the board (the caller's scope) and are dated by the active branch's business date.
- **Package count:** declared packages counted by their type on the inbound board (`packageCounts`, with `declaredUnitCount` as their total), from one query for the page. The type shows as its key until the pack supplies words.
- **Late:** decided by the server.
- **Arrival window:** `overdue`, `today` or `next_7_days` (today through six days after), worked out from the business date of the caller's active branch. A window uses that branch's date even when the read's scope covers other branches.
- **Waiting terms:** how many minutes a supplier's vehicle may wait for free at a branch, and the rate for each extra hour. One row per supplier and branch, saved with `saveSupplierWaitingTermsCommand`; a change sends the version read. A zero rate means no charge.
- **HTTP client:** `httpPurchasingApi` talks to the purchasing routes for the inbound board, the purchase-order list, receiving, packing-list import and order import; `MemoryPurchasingApi` is for tests and building.

## Commands

A purchase order is saved (draft, no number), then confirmed (number, version 2). An expected receipt is saved against lines of a confirmed order of the same supplier, then submitted (number). Declared packages use the `declared_package` series. A missing series shows as `series_not_found`.

## Goods receipt

`saveGoodsReceiptDraftCommand` keeps a draft (new, or a change with the version read). `confirmGoodsReceiptCommand` posts through `ports.receiveStock` and `ports.createInspectionRequest`; `discardGoodsReceiptDraftCommand` keeps a draft as discarded. `recordUnloadingCommand` appends one timer event; it is refused unless the receipt is a draft and the action fits the state. Confirm is refused with `unloading_still_open` while the timer is running or paused, and allowed if it never started or is completed. A count beyond tolerance also needs `purchasing.goods-receipt.approve` in `granted` and a confirmer who is not the last saver.

## Routes

| Route                                                                         | Key                                  |
| ----------------------------------------------------------------------------- | ------------------------------------ |
| `GET inbound-board`, `GET inbound-board/summary`, `GET expected-receipts/:id` | `purchasing.expected-receipt.view`   |
| `GET expected-receipts/:id/package-labels`                                    | `purchasing.expected-receipt.view`   |
| `GET package-types`                                                           | `purchasing.expected-receipt.view`   |
| `GET purchase-orders/import/template`                                         | `purchasing.purchase-order.save`     |
| `POST purchase-orders/import/preview` (multipart `file`, `payload`)           | `purchasing.purchase-order.save`     |
| `GET purchase-orders`, `GET purchase-orders/:id`                              | `purchasing.purchase-order.view`     |
| `GET open-order-lines/suppliers`, `GET open-order-lines?supplierId=`          | `purchasing.expected-receipt.save`   |
| `GET packing-lists/template?supplierId=`                                      | `purchasing.expected-receipt.save`   |
| `POST packing-lists/preview` (multipart `file`, `payload`)                    | `purchasing.expected-receipt.save`   |
| `POST packing-lists` (multipart `file`, `payload`)                            | `purchasing.expected-receipt.save`   |
| `GET goods-receipts/:id`                                                      | `purchasing.goods-receipt.view`      |
| `GET waiting-status`                                                          | `purchasing.expected-receipt.view`   |
| `POST expected-receipts`                                                      | `purchasing.expected-receipt.save`   |
| `POST expected-receipts/:id/submit`                                           | `purchasing.expected-receipt.edit`   |
| `POST expected-receipts/:id/void`                                             | `purchasing.expected-receipt.cancel` |
| `POST goods-receipts`, `POST goods-receipts/:id/confirm`                      | `purchasing.goods-receipt.save`      |
| `POST goods-receipts/:id/unloading`                                           | `purchasing.goods-receipt.save`      |
| `POST goods-receipts/:id/discard`                                             | `purchasing.goods-receipt.cancel`    |
| `POST supplier-waiting-terms`                                                 | `purchasing.supplier-terms.save`     |

The board lists submitted expected receipts. A stage is `expected` with no goods receipt, `unloading` with a draft and `confirmed` with a confirmed one.

## Troubleshooting

| Symptom                                                                                             | Likely cause                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A stage shows its key (such as `put_away`) instead of a word                                        | The stage is new in the contract. Add its `purchasing.stage.*` word to `platform/ui/src/i18n/en.ts` and its tone to `ui/stage-chip.tsx`                             |
| A package shows its type key (such as `unit_a`), not a word                                         | Expected for now. Package words will come from the edition's pack in a later task                                                                                   |
| The tiles say the counts could not be loaded while the table shows rows                             | The summary read failed. Check the host's `businessDateOf` and that a branch is active (AUTH-006)                                                                   |
| Confirm shows "The person who entered this cannot approve it."                                      | The same user saved the draft and tried to confirm a beyond-tolerance receipt. Another user with approve must confirm.                                              |
| Confirm shows "Someone with the approve permission must do this."                                   | The receipt needs approval and the caller has no approve right.                                                                                                     |
| A command fails with `series_not_found`                                                             | The number series for that document type was not created. The seed creates them with `saveSeries`                                                                   |
| A save is refused with `too_many_decimals`, such as "(12.5 H87, at most 0 decimals)"                | The quantity has more decimals than its unit allows. Enter a whole number for a count unit, or change the unit's decimals under Units                               |
| An import is refused with `purchase_order_already_arrived`                                          | An order from this system with this number already exists, even from a draft or a lost reply with a new command id. Show that order; do not import again            |
| A file commit is refused with `order_rows_refused`                                                  | Preview the file, fix the refused rows, and upload again. Nothing was written                                                                                       |
| A save is refused with `unit_unknown`                                                               | The unit is not in the unit list: add it under Units                                                                                                                |
| The open order lines read is refused with `unit_unknown`                                            | A line is ordered in a unit the list does not know or has retired; the message names the unit and the line. Add the unit under Units                                |
| A save is refused with "Lots, handling units and variants are not supported yet."                   | A draft change or variant was sent                                                                                                                                  |
| A save is refused with `package_attribute_invalid` or `package_attribute_missing`                   | An attribute is not on the package type, its value does not fit, or a required attribute is missing. The message names the package and the attribute                |
| The purchase order list refuses `receiptProgress` the same way                                      | Filtering by receipt progress is not supported yet                                                                                                                  |
| A save is refused with `package_type_unknown` or `packages_do_not_add_up`                           | The type is not in the edition pack, or package quantities do not sum exactly to the line                                                                           |
| A confirm is refused with "Someone with the approve permission must do this." (`approval_required`) | A line is beyond tolerance. Someone with `purchasing.goods-receipt.approve`, other than the last saver, confirms it                                                 |
| Void refused with `expected_receipt_in_use`                                                         | Receiving has started: discard the goods receipt draft first                                                                                                        |
| A save is refused with `declared_beyond_tolerance`                                                  | Other expected receipts already declare this order line: void or correct them, or raise the order                                                                   |
| A goods receipt stays a draft after an inventory error                                              | The confirm is one transaction: the number, the posting and every row were rolled back. Fix the cause and confirm again with the same body                          |
| The board or the summary is refused for a business date, or Next 7 days is empty                    | The host gave no `businessDateOf` or its date is wrong. Check what `PurchasingModule.register` is given. With no active branch the read is refused as outside scope |
| An unloading action is refused with `unloading_not_allowed`                                         | The action does not fit the timer state: start first, pause only while running, resume only while paused. A confirmed or discarded receipt takes no action          |
| Confirm is refused with `unloading_still_open`                                                      | The timer is running or paused. Complete it, then confirm                                                                                                           |
| A confirmed receipt has no waiting charge row                                                       | An input is missing (expected receipt, gate visit, supplier terms or unloading start), or another receipt already charged the visit                                 |
| The waiting status is refused naming `now`                                                          | The host gave no clock. Check that `PurchasingModule.register` is given `now`                                                                                       |
| The receiving screen shows no Waiting panel                                                         | The delivery has no gate visit, or the receipt is confirmed and no waiting charge was recorded (see the row above)                                                  |
| A save is refused naming `attachments`                                                              | A photo is still pending, was rejected, belongs to another user or tenant, or is already attached to another record. Upload it again and save with the new id       |
| A save is refused naming `attachments` with a count over the limit                                  | The receipt already holds photos and the save would pass `photosPerReceiptMax`. Files are never detached, so send fewer new photos                                  |
| Waiting terms are refused naming `ratePerHour`                                                      | The rate has more decimals than its currency allows. Send, for example, `600.00` in BDT.                                                                            |
| Waiting terms are refused naming `expectedVersion`                                                  | The supplier already has terms at this branch (send the version read) or has none yet (send null).                                                                  |
| A packing list preview refuses a spreadsheet number with many decimals                              | Use the template, whose quantity column is text, or format the column with the unit's decimals                                                                      |
| A packing list preview refuses `packing_list_mapping_incomplete`                                    | Map every required column, or upload the template whose headers match the fields                                                                                    |
| A purchase order import preview refuses `column_missing`                                            | Upload the template whose headers match the required fields                                                                                                         |
| A purchase order import preview refuses `order_header_differs`                                      | Every row of one order number must share the same supplier, order date and currency                                                                                 |
