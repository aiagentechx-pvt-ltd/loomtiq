# quality

Tier `core`. Postgres schema `quality.*`. Nx tags: `tier:core`, `module:quality`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/quality`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

- **Inspection request:** a request to inspect one lot of an item, from a supplier or made by hand. It moves through states: requested, ready, in progress, awaiting decision, decided or cancelled. A request with no standard yet shows as "No standard" and is never hidden.
- **State `ready`:** the state a request is created in. It can be decided from `ready` or `awaiting_decision`; `needs_standard` returns when standards arrive.
- **Standard:** the named, versioned set of checks an item is inspected against.
- **Characteristic:** one thing a standard checks, such as a length or a count of defects.
- **Sampling plan:** how many units of a lot are inspected.
- **Sample unit:** one drum, box, pallet or piece taken for inspection.
- **Verdict:** the result of the checks for a lot: pass or fail.
- **Disposition:** what happens to the lot after the verdict. The slice has two actions, release and reject.
- **Release:** a disposition that lets the lot go on: its held stock becomes available.
- **Reject:** a disposition that blocks the lot, with a reason: its held stock becomes blocked as rejected.
- **Receiving finding:** a package of the request's goods-receipt line whose weight was beyond tolerance when received. Quality stores none; it reads them through an optional host port when asked.
- **Request stock key:** one row of a request made from handling units: a stock key, the unit's code and its quantity. The keys add up exactly to the lot. Rows are append-only and are never updated or deleted; a request made with `stockKeyId`, or with no stock, has none.
- **Inspection place:** a `quality` location of the branch where a lot waits for its inspection. The lot moves there as a whole; a sample quantity is not supported.
- **Move to inspection:** the store's action that moves a request's whole lot to an inspection place. The request follows its stock to the new stock key.
- **Concession:** a decision to use material that failed its standard, which needs a second person's approval.

## Creating a request

`createInspectionRequestCommand({ branchId, companyId, ports })` is a command factory: the host builds it per request with the principal's active branch. It needs `quality.request.save`, checks the item and the supplier through `QualityPorts`, refuses a variant, starts the request `ready` when its stock key sits in a `quality` location (or there is no stock key) and `requested` otherwise (`ports.lookupStockLocationType`, run in the command's transaction), and numbers the request from the `inspection_request` series after validation. One goods receipt line makes one request. A body with `stockKeys` (handling units) stores one `inspection_request_stock_key` row per key, sorted by stock key id, and leaves the request's own `stock_key_id` null. The keys must add up exactly to the lot quantity, or the create is refused on `stockKeys` with `stock_keys_do_not_add_up` before the number is allocated. One `ports.lookupStockPlaces` call decides the state: `ready` only when every key sits in a `quality` location, `requested` otherwise (a key inventory does not know counts as not in one); a host that wires no `lookupStockPlaces` gets an `Error` naming the port. The audit row of such a request carries `stock_key_count`. The host wires the ports in one file (quality imports no peer module).

## Deciding a request

`decideDispositionCommand({ branchId, companyId, businessDate, ports })` releases or rejects a request that is `ready` or `awaiting_decision`. Release moves the held stock to `available`; reject moves it to `blocked` with reason `rejected`. The stock change runs through `ports.changeStockStatus` as a nested command (id from `deriveCommandId`), so the decision and the stock move commit or fail together. A lot with no stock key is only recorded. Needs `quality.disposition.save`.

The routes are `GET quality/worklist`, `GET quality/requests/:requestId`, `GET quality/requests/:requestId/findings` (both `quality.request.view`; the second answers `{ rows: [] }` for a request with no source line or a host with no `receivingFindings` port) and `POST quality/requests/:requestId/disposition`. The branch is the signed-in user's active branch. The worklist has no due date, standard, inspector or concession in the slice, so those columns are fixed and an inspector filter matches nothing. The rows and the tab counts read through the index `inspection_request_tenant_branch_state_idx` (tenant, branch, state).

## Moving a lot to inspection

`moveToInspectionCommand({ branchId, ports })` moves the whole lot of a `requested` or `ready` request to an inspection place. It needs `quality.inspection-move.save`, checks that the branch is in scope, then refuses a stale version (conflict), any other state (`inspection_request_not_movable`) and a request with no stock key (`inspection_request_has_no_stock`). The transfer runs through `ports.transferStock` as a nested command (id from `deriveCommandId(commandId, 'move-to-inspection')`, the body's business date and note, and the request as source document), so the move and the request update commit or fail together. A host that wires no `transferStock` gets an `Error` naming the port. Afterwards `ports.lookupStockLocationType` must say the new stock key sits in a `quality` place, or the move is refused with `not_an_inspection_place` and the transfer is undone with it. The request then stores the new stock key, `requested` becomes `ready`, and one audit row on `inspection_request` records the key, the movement and, when it changed, the state.

The route is `POST quality/requests/:requestId/move-to-inspection` (the request id in the address and the body must match). The worklist rows carry `place` when the host wires `ports.lookupStockPlaces` (one call per page); `place` is null for a request with no stock key or an unknown key, and left out when the port is absent.

## Disposition screen

`DispositionScreen({ api, requestId, canDecide, onDecided })` in `ui/` shows one request and, for a user with `quality.disposition.save`, the Disposition card: five choice tiles (Release the lot, Partial release, Hold and inspect more, Reject the lot, Concession; the three that need results, a sampling plan or a second person stay turned off and say why), Remarks, a turned-off Save draft and one primary button, "Release" or "Confirm reject". Release is chosen at load. Remarks are optional for a release (sent trimmed, or null when empty) and are the required "Reason for rejecting" while Reject is chosen; a refused form shows the message of its first problem. The chosen tile lives in the screen's state (`ui/disposition-options.ts` lists the options). The page title names the lot ("Lot LOT-7 — result & disposition"); the line under it holds the request number, supplier, item, variant, lot quantity, deadline and place, leaving out what the request lacks. The header chips say "Decision needed" while the request is ready or awaiting a decision, the state word otherwise, then Urgent, Overdue and the other flags. It talks to the `QualityDecisionApi` port: `MemoryQualityApi` for tests and building, `httpQualityApi` for the real routes. A decision uses one command id per choice, reused on a retry; choosing the other tile makes a new one. Below the header come four tiles (Sample units inspected, Lot average score, Failed units, Groups), each "—" with the reason it has no figure, then the "Test results by sample unit" card (a Pass / Within tolerance, flagged / Fail legend and a nothing-yet message) and, only when the lot has findings, the "Receiving findings" card. Recording results is not built, so the tiles and the card are slots. A failed findings read shows an alert in the findings place. The Disposition card sits beside "What this changes" in two columns (stacked when narrow). That card has a meter of the whole lot that follows the chosen tile ("Available" or "Blocked as rejected", with the quantity), the two effect sentences and the stock note, an "Approvals" panel ("No approval step is set up") and an "After the decision" list: one real row, "Stock status changes in inventory", and four "Not set up" rows (supplier claim, connected system, supplier scorecard, planning; `ui/decision-effect-rows.ts`). It is hidden once the request is decided, and shown without the card for a user without the right.

## Worklist: where the lot is, and moving it

The filter row has kind tabs (All, then each inspection kind) above the search and Due by fields. A tab narrows every column and its count; Clear filters returns to All.

Each column is a kit `BoardColumn` named by its state word; the ready column reads "Ready to inspect". Its count sits inside the heading and is left out while unknown. A card is a kit `BoardCard`: the request number opens it, the chips (Urgent, Overdue, Concession asked, No standard, then "Due {date}") follow it, and the lines come from `worklistCardLines`: kind with lot and quantity, then item, supplier, place, and for In progress the inspector and "Progress is not recorded yet" (nothing records progress yet). A fact the request lacks is left out, never a dash. A card adds no heading, so the column headings are the only level-3 headings.

A worklist card and the decision page's subtitle show the lot's place ("At INS-01 Inspection area") when `row.place` is set; no place line when it is null or absent. `InspectorWorklist` takes `canMove` (the user holds `quality.inspection-move.save`) and `inspectionPlaces` (the quality places of the branch, loaded by the host). With `canMove`, a `requested` or `ready` card that has a place shows Move to inspection, which opens a dialog with the other inspection places. The dialog sends `QualityReadApi.moveToInspection` with one command id per intent, reused on a retry, and shows a refusal's message; the worklist reloads after a move.

`InspectorWorklist` draws its own page frame: the crumbs Inspection / Worklist, the title "Inspection worklist" and the subtitle. The header has a My work / Team toggle (Team at load) and Request material to inspection, turned off with its reason because nothing asks the store for material yet. My work reads nothing and shows "Requests are not assigned to inspectors yet." because requests have no inspector until work starts. Four tiles follow: Awaiting decision is the column's own count (from `countsByState`, so it follows search, kind and due-by, and reads "—" until the counts arrive, never 0); Due today, Overdue and Median turnaround read "—" with a reason, as no read gives them (`tileFigure` and `countOf` in `worklist-tile-figures.ts`).

Card actions come from `worklistCardActions` (state, `canMove`, `canDecide`, place), at most one primary: a Requested card offers Move to inspection; a Ready card offers Start (turned off, with the line "Result capture is not built yet" beside it, as nothing records a result yet), Move to inspection and, with `canDecide`, Decide; an In progress card offers none; an Awaiting decision card offers a primary Decide. `InspectorWorklist` takes `canDecide` (default false: the user may open a request to decide it); Decide calls `onOpenRequest` with the row, the same as the request number.

## Troubleshooting

| Symptom                                                              | Likely cause                                                                                                                                             |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A decision fails with `insufficient_stock` or `disposition_required` | Inventory refused the status change; nothing was stored, so decide again once the stock is right                                                         |
| A move fails with `inspection_request_not_movable`                   | The request is in progress, awaiting a decision, decided or cancelled; material moves only while it is requested or ready                                |
| A move fails with `not_an_inspection_place`                          | The chosen place is not a `quality` location of the branch; choose an inspection place                                                                   |
| A decision fails with `insufficient_stock` after a plain transfer    | Someone moved the lot with a transfer, not through the request, so the request still names the old key. Move the lot back to the place the request names |
| A second request for one goods receipt line is refused               | One line makes one request (unique index on the source line); read the first one                                                                         |
| A tab count differs from the rows below it                           | Counts ignore the tab but follow search, kind and due-by. Clear those filters                                                                            |
| A create fails with `stock_keys_do_not_add_up`                       | The quantities of the request's stock keys differ from the lot quantity; send each unit's own quantity                                                   |
| A create fails with an error naming `lookupStockPlaces`              | The host builds the command without that port; a request made from handling units needs it                                                               |
