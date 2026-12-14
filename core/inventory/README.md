# inventory

Tier `core`. Postgres schema `inventory.*`. Nx tags: `tier:core`, `module:inventory`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/inventory`). Inventory keeps read-only `item_copy` / `item_variant_copy` rows filled by `applyItemChange` (the host registers it on master-data's listener). The master lives in `core/master-data`; this module never imports it.

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

| Term | Meaning |
| --- | --- |
| item copy | Inventory's local row for a master-data item, keyed by the master's id |
| listener | `applyItemChange`, run inside master-data's write before commit |
| backfill | Later job (INV-T11c) that pages master-data's feed into the copies |
| location | A branch-owned place where stock sits; `path` is codes from the root joined by `/` |
| location type | One of `locationTypes` (physical or virtual). At most one of each virtual type and `in_transit` per branch |
| material request | A branch document asking for stock to a production place; states are `open`, `closed` and `cancelled` |
| request line | One item and variant quantity on a material request; lines are never deleted while the request remains |
| request history | Who raised, cancelled or issued one material request, and when: the audit rows of the request header only, newest first, a page at a time (`readMaterialRequestHistory`); its lines and reservations are audited under their own ids and are not shown |
| requestable item | An active item copy a material request may ask for; the raise screen lists it with its code, name and base unit code |
| needed-by date | The business date by which the requested stock should arrive at the production place |
| raised | The business date and person name recorded when the material request was created |
| stock key | One stored combination of item, variant, location, status, status reason, owner and optional lot, serial, handling unit and segment |
| status reason | Optional machine token on a stock key (lowercase letters, digits, `_`); different reasons are different keys |
| owner | Who the stock belongs to: `own`, or consigned/supplied with an `owner_party_id` |
| interning | A posting creates its stock keys with one `internStockKeysInOrder` call (dedupe, sort by identity text, one multi-row insert with `onConflictDoNothing`, then one select matched by identity text); equal identity text is the same key |
| posting lookups | What a posting reads before its line loop (`loadPostingLookups`): the stock keys, the item copies and places of the lines and keys, and the unit code of every base unit, one query each however many lines; a line then asks the lookups, which refuse as a per-line read did |
| attribute definition | A pack entry (`attribute-definitions`) naming one attribute of a lot or handling unit: its code, value type, unit or allowed values, and who may supply it |
| handling-unit type | A pack entry (`handling-unit-types`) saying how many content keys a kind of handling unit holds, which types it may contain and which attributes it requires |
| attribute source | Who supplies an attribute's value; one of `stockAttributeSources` (`supplier`, `measured`) |
| attribute problem | One attribute value that breaks its definition, named by its place in the sent list and its code: `attribute_not_defined`, `attribute_source_not_allowed` or `attribute_value_invalid` (`checkAttributeValues`) |
| balance | Stored on-hand and reserved quantity at a stock key, in the item's base unit; a stored sum of the ledger |
| stripe | Integer slice of a busy key's balance (default 0); `readBalances` sums stripes |
| base unit | The item copy's `base_unit_id`; balances store no unit column |
| movement | One posted stock change (type, command id, business date, posted instant); append-only |
| movement line | One positive quantity from a from key to a to key, with entered unit, base quantity and conversion |
| ledger | The append-only movements and lines; the truth that balances must match |
| tracking policy | Per-item inventory rules; version 0 is only `inspection_required` |
| ledger versus balance | The ledger is the truth; balances are written only with ledger lines in the same posting transaction |
| receipt | A posted movement of type `receipt`: stock arrives from the supplier location into a physical location (`receiveStockCommand`) |
| supplier location | The branch's one virtual `supplier` location, made on the first receipt; it holds stock keys but never a balance |
| status from policy | A receipt is `quality_hold` / `awaiting_qc` when the item's tracking policy requires inspection, otherwise `available` |
| status change | A movement of type `status_change`: stock moves between statuses in the same location (`changeStatusCommand`) |
| placement | A stock move between physical places that keeps status: put-away, transfer, issue to production, return from production (`postPlacement`) |
| sink | A branch virtual location that stock leaves to (`scrap`, `consumption`, `customer`, `adjustment`); `ensureVirtualLocation` makes one per type; it holds keys but never a balance |
| adjustment direction | A negative adjust line takes stock from the named key to `adjustment`; a positive line adds stock from `adjustment` to the key; the posted line quantity is always positive |
| WIP | Stock sitting on a `production` location after an issue to production, before a production report or a return |
| put_away | Moves stock from receiving, quality or staging into storage or staging |
| transfer | Moves stock between physical places in the same branch, status unchanged; a source document is optional, and one that names a document cannot be reversed |
| adjustment | Moves stock into or out of the virtual adjustment location; needs a reason |
| issue_production | Issues available stock from storage or staging onto a production location |
| return_production | Returns available or held stock from production to storage, staging or quality |
| issue_general | Issues available stock from storage or staging to consumption; needs a reason |
| ship | Ships available stock from storage or staging to the customer; needs a source document |
| scrap | Scraps stock of any status to the scrap location; needs a reason |
| opening balance | Cutover stock posted once from the virtual `opening` location (`openingBalanceCommand`); never an adjustment |
| cutover | The go-live business date when opening stock is counted in; who may post is the permission until a stored date exists |
| opening_balance | Creates opening stock from the virtual opening location into a physical place |
| production report | One `production` movement that records what a floor step consumed from WIP and what it made (`productionReportCommand`); needs a source document (job or cut-order). Genealogy of which consumed lines made which output arrives in M2; until then the shared source document links them |
| consumption | A production-report line that takes stock from a `production` location into the branch's virtual `consumption` sink |
| output | A production-report line that creates (or adds to) stock from the virtual `production_output` source into a physical place |
| production | Consumes from production and/or places output from production_output; needs a source document |
| reversal | A posted movement that mirrors another (`reversal_of`), netting it to zero per key; never an edit (rule 7). Checked against the original type; permission `inventory.reversal.save` |
| disposition id | Quality's decision id on a status change; stock leaves `awaiting_qc` only with one (inventory checks that it is present, not that it exists) |
| tracking policy | (above) set by `setInspectionRequiredCommand`; it affects only later receipts |
| batched increase | `increaseBalances` (`infra/posting.sql-escape.ts`): one statement raises every balance of a posting that only adds stock (receipt, opening balance, inbound sink); rows summed per key and sorted by stock key id, version rising by the line count |
| conditional decrement | `decreaseBalanceUnreserved`: one statement that takes stock only if the unreserved quantity covers it |
| checked id | A UUID naming another module's row; confirmed by the write path, not an FK |
| stock line | A stock key in a physical location with on-hand above zero, shown with its pack state |
| reserved | How much of a stock line's on-hand is held for open requests, in the item's base unit |
| available to promise | On-hand minus reserved when the line is `available`; otherwise null (held stock is not free to promise) |
| state | A pack label key from `classifyStockState` (location type, status and status reason) |
| ledger row | One movement line as history: from and to places, entered and base quantities, who posted |
| refusal code | The `inventoryCommandErrors` code on an `InventoryRefusal` (`insufficient_stock`, `route_not_allowed`, …); the HTTP filter maps the three 422 codes by this, never by English text |
| simulation | A seeded, random sequence of real movement commands against the test database; after every step it checks invariants I1, I2, I3 and I5 |
| seed | The fast-check seed that rebuilds the same step list; a failing run prints it so the case can be replayed |
| reservation | A hard hold of base quantity at one stock key for one request line. It records the allocation policy id and version that chose it |
| hard reservation | A reservation that stock cannot be taken from by other requests; the only kind (no soft reservation and no expiry yet) |
| consumed | The base quantity of a reservation already issued; never more than reserved together with released |
| released | The base quantity of a reservation let go without being issued; `consumed + released` never exceeds `reserved` |
| raise | `raiseMaterialRequestCommand`: checks the place is an active `production` location of the branch and each item and variant exists, converts each quantity to the base unit, numbers the request from the company's `material_request` series and stores it `open`. Permission `inventory.material-request.save` |
| cancel | `cancelMaterialRequestCommand`: an `open` request becomes `cancelled` with a reason and a higher version; the sent `expectedVersion` must match, and a request that is not open is refused with `request_not_open`. Permission `inventory.material-request.cancel` |
| request number | The text from the `material_request` number series (for example `MR-00001`), unique per tenant |
| allocation proposal | `readAllocationProposal`: per request line, the stock the policy would take and why other stock was skipped (`not_available`, `not_issuable_place`, `no_unreserved_quantity`, `need_met`). It holds nothing |
| allocation plan | `planAllocation`: lines in needed-by date, request number and line number order; stock an earlier line took is not offered to a later one. The hold task reuses it |
| allocation board | `readAllocationBoard` and `readAllocationBoardSummary`: open request lines needed within the window (overdue lines included), with need (asked less issued), allocated, available to allocate, waiting on inspection and gap, all in the item's base unit. The business date is an argument from the host. Free is unreserved available stock on an issuing place; waiting is on-hand in `quality_hold` anywhere plus available stock on a `quality` or `receiving` place. Two lines sharing an item each see that item's whole free quantity; the proposal settles it line by line (Q11) |
| coverage kind | The first that covers what is still to be allocated: `allocated`, `can_allocate`, `waiting_on_inspection`, `short` (`coverageOf`). The gap is what is missing even when all waiting stock is released |
| open need | A line's requested base quantity less what it already holds (reserved and not released). Never below zero |
| first in | The instant a stock key was created, which is when stock first came to that place; lot receipt dates replace it once lots exist |
| allocated (on a request line) | The base quantity still held for the line by open reservations (reserved minus issued minus released); issued is the sum already consumed, and open is requested minus issued, never below zero |
| read requests | `readMaterialRequests` (page of requests, newest first, optionally one state, with the line count), `readMaterialRequest` (one request with each line's requested, allocated, issued and open quantity in the item's base unit, or null when it is not in the caller's scope) and `readRequestReservations` (each reservation with its state, place, policy and who reserved it). A reservation is `open` while quantity is still held, else `consumed` if anything was issued, else `released`. Permission `inventory.material-request.view` |
| allocate | `allocateCommand` (permission `inventory.allocation.save`): plans with `planAllocation`, then holds each taken stock key as a hard reservation with the policy id and version. `reserveBalance` raises `reserved_base` only when on-hand less reserved still covers it; keys are held in stock key id order across the whole command, and one refused key refuses the whole command with `insufficient_stock` |
| release | `releaseReservationsCommand` (permission `inventory.allocation.cancel`): lets go of what open reservations still hold, with a reason; `unreserveBalance` lowers `reserved_base` only when it stays at or above zero. A released or fully issued reservation is refused with `reservation_not_open`. Cancelling a request releases its open reservations in the same transaction, with the cancel reason |
| issue against a request | `issueAgainstRequestCommand` (permission `inventory.issue-production.save`): in one transaction it adds the quantity to the reservation's `consumed`, lowers `reserved_base` with `unreserveBalance`, runs `issueToProductionCommand` nested (command id derived from the issue's) with source document `material_request` and the `MR-` number, and closes the request when issued reaches requested on every line. More than the reservation still holds is refused with `issue_exceeds_reservation` (Q12), a reservation that is not open or not of this request with `reservation_not_open`, a closed or cancelled request with `request_not_open` |
| stock key place | The location a stock key sits in, with its code, name and type; `readStockKeyPlaces(tx, stockKeyIds)` reads it for a set of keys in one statement inside the caller's transaction, and a key that does not exist or is not visible is absent |
| stock count | A branch document that freezes some places and compares what people count there with the quantity on hand when it opened; states are `counting`, `review`, `posted` and `cancelled` (`stock_count`) |
| scope place | A place in the scope of a stock count (`stock_count_location`). Its `freezing` flag is true while the count is `counting` or `review` and turns false, never back, when the count is posted or cancelled |
| named place | A scope place the user chose (`named` true); the active places under it are scope places too, with `named` false |
| count line | One stock key to count (`stock_count_line`), with its expected quantity and, once counted, the counted quantity, who counted and when; all counted columns are set together or all null |
| expected quantity | The on-hand base quantity of a stock key when the count opened (`expected_base`); always above zero, never changed afterwards |
| freeze | A stock count holds its scope against movements while it is `counting` or `review` |
| frozen place | A scope place whose `freezing` flag is true, so a movement into or out of it is refused with `stock_frozen_by_count` |
| count sheet | `StockCountScreen`: counted quantities are entered per line, saved in groups of at most 500, then counting is finished; a blind count never shows expected quantities |
| open | `openStockCountCommand`: names places (and optionally items), expands the scope, freezes it and stores the expected on-hand of every stock key in the scope. Permission `inventory.stock-count.save` |
| scope | The named places of a stock count and every active `storage`, `staging` or `quality` place under them by path, fixed when the count opens |
| snapshot | The stock keys in the scope with on-hand above zero when the count opens, each stored as a count line with that on-hand as `expected_base` |
| count size | The most lines one stock count may hold: the pack's `maxLines` when the host wired `stockCountRules`, otherwise `stockCountLimits.linesCeiling`, and never above that ceiling |

## Raise screen

`RaiseMaterialRequestScreen` (`ui/`) raises a material request: a production place, a needed-by date (default the branch's today), a note and lines of items and quantities. The item list is the first page (at most `inventoryReadLimits.pageSizeMax`) of `requestableItems`; each line's unit is the item's `baseUnit`. The body is checked with `raiseMaterialRequestCommandSchema` before it is sent, and `forDocument` is sent as null. One command id is kept per intent: a retry after a refusal or a lost reply reuses it, and "Raise another" starts a new one. The host gives `productionPlaces`; the read contract has no location list.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| An item is missing in inventory | The listener was not registered for the tenant, or the backfill has not run |
| A stock line is missing | On-hand is zero, the key is on a virtual location, or it sits on another branch |
| Available-to-promise is null while on-hand exists | The line is not `available` (for example quality hold); reserved still shows |
| Available-to-promise is less than on-hand | Part of the balance is reserved for open requests |
| A state shows as unclassified | No pack rule matched the location type, status and status reason; check the host's `stockStates` port |
| Two stock keys for the same stock | A dimension differed (status reason, owner, segment, or null vs value under NULLS NOT DISTINCT) |
| Stock key refused: item not in inventory yet | No `item_copy` for that id; register the listener or run the backfill first |
| An update on the ledger is refused | `movement` and `movement_line` are append-only; only insert is allowed |
| A receipt is refused: `unit_not_convertible` | The entered unit has no fixed relation to the item's base unit; item-specific conversions are not in the slice |
| No stock shows after a receipt | The receipt was refused or rolled back (read the failure fields), or the stock is on hold: look in the stock explorer by status |
| `insufficient_stock` although stock exists | The stock is reserved, or it sits on another stock key (another status or location) |
| `disposition_required` | The stock is on hold for inspection (`awaiting_qc`); a quality decision must release or reject it |
| issue refused for held stock | `issue_production` allows only `available`; held stock must be released (or scrap/return) first |
| ship refused for held stock | `ship` and `issue_general` allow only `available`; scrap accepts any status |
| a count correction added stock | A positive adjustment line posts from the `adjustment` location onto the named key |
| opening stock shows in the adjustment report | Opening must use `opening_balance`, not adjustment; filter the ledger by movement type |
| production report refused from storage | Consumption lines must start on a `production` location (WIP); issue to production first |
| `insufficient_stock` on a production report | A consumed line asked for more than the WIP balance; the whole report rolls back, including any output |
| reversal refused | The original has a source document or disposition, is itself a reversal, is not reversible, was already reversed, or the stock has moved on (`insufficient_stock`) |
| a reversal doesn't show in the ledger | Fixed: the ledger returns `reversalOf` from `movement.reversal_of` (it used to hard-code null) |
| a cut order sent by code is missing from the ledger | Fixed: a source document with a type and code shows even when `id` is null |
| A balance differs from the ledger | A write bypassed the posting, or stripes were only partly updated |
| a simulation seed fails | Rerun the failing seed and path from the error (fast-check prints both), then reduce the step list until the first bad step; never weaken an invariant |
| a concurrent simulation step deadlocks | Balances were not changed in stock key order; report the seed and path (rule 10), never loosen the check |
| a posting's statement count grows with its lines | A line read an item, place, key or unit code itself; add it to `loadPostingLookups` and ask the lookups in the line loop (R23). `posting-statements.integration.spec.ts` counts it |
| concurrent postings deadlock with `40P01` on `stock_key` | Keys were created one line at a time in different orders; a posting must create every key with one `internStockKeysInOrder` call after checks. Balances stay sorted by key id; `increaseBalances` relies on that order being the VALUES order |
| `attribute_value_invalid` on a decimal | The value has an exponent or too many decimals for the unit, or the unit differs from the definition's `unitCode` |
| raise refused: no `material_request` number series for the company | The branch's company has no series for document type `material_request`; save one with `saveSeries` (for example template `MR-{seq:5}`) |
| a proposal is refused with `no_allocation_policy` | The host did not wire `InventoryPorts.allocationPolicy`; inventory never assumes an order |
| a skipped line shows less than its on-hand | A skipped quantity is the unreserved part at that line, after earlier lines took theirs |
| a request page costs more statements as it grows | A read added a query per request or line; counts and totals must come from one grouped query over the page (`infra/material-request-queries.ts`) |
| `insufficient_stock` on allocate | The stock was taken since the preview; read the proposal again |
| transfer or status change refused for allocated stock | The stock is held for a request line; release it first |
| a board row shows free stock another line also shows | Lines of one item each see the item's whole free quantity (Q11); read the proposal to see how it is shared |
| release fails with an error naming a stock key and a quantity | The balance holds less reserved than the reservation says; the ledger and the reservations disagree. Report it; never loosen the guard in `unreserveBalance` |
| an issue against a request can't be reversed | The movement has a source document, so `reversal_not_allowed`; return leftovers with `return_production` |
| a transfer can't be reversed | It names a source document (for example an inspection move), so `reversal_not_allowed`; move the stock back with a new transfer |
| `stock_frozen_by_count` | A counting or review stock count covers this place for this item; post or cancel the count first. The detail names the count number and the place code |
| Finish counting stays disabled although every line has a number in the table | A line still has an unsaved draft, or the server never stored a count for that line; save every change first |
| `count_scope_changed` on finish | Stock appeared on a scope place after the count opened; cancel this count and open a new one. A place created under a frozen place later is not in the scope |
| `count_place_not_countable` | A named place is not an active storage, staging or quality place of this branch (wrong type, inactive, unknown, or another branch). The detail names the place code or id |
| `count_scope_overlap` | Another counting or review stock count already covers one of the scope places, even for other items. The detail names that count number and the place code |
| `count_scope_empty` | No stock key in the scope has on-hand above zero for the chosen items |
| `count_scope_too_large` | The scope has more stock keys with on-hand above zero than the count size. The detail names the line count and the limit. Count fewer places or items, or one zone at a time |
| open refused: item not found | An item id on the open command has no item copy; the detail names the id |
| open refused: no `stock_count` number series for the company | The branch's company has no series for document type `stock_count`; save one with `saveSeries` (for example template `CNT-{seq:5}`) |
| open refused: pack limit | The host's `stockCountRules` set `maxLines` below the keys in the scope; a pack value above `stockCountLimits.linesCeiling` is refused when the pack is loaded |
| a place created under a frozen place after opening is not frozen | The scope is fixed when the count opens (Q18); cancel and open a new count to include the new place |

The `stateKey` stock filter is built in SQL by `stockStateCondition` (`infra/stock-queries.ts`), with the meaning of `classifyStockState`: a rule matches when every list it has holds the value, rule k wins when no earlier rule matches, and `unclassified` is no rule matching. A page is one query with a limit, like any other stock page. The board's reservation totals sum only the lines of open requests in the window. The stock search field waits `STOCK_SEARCH_DEBOUNCE_MS` (300) after the last key; the other filters send at once.

## HTTP routes

Host prefix `/v1`. The controller is `@Controller('inventory')`. Commands use the principal's `activeBranchId` (AUTH-006 when none).

| Method | Path | Permission |
| --- | --- | --- |
| POST | `/movements/receipt` | `inventory.receipt.save` |
| POST | `/movements/put-away` | `inventory.put-away.save` |
| POST | `/movements/transfer` | `inventory.transfer.save` |
| POST | `/movements/adjustment` | `inventory.adjustment.save` |
| POST | `/movements/status-change` | `inventory.status-change.save` |
| POST | `/movements/issue-to-production` | `inventory.issue-production.save` |
| POST | `/movements/return-from-production` | `inventory.return-production.save` |
| POST | `/movements/general-issue` | `inventory.issue-general.save` |
| POST | `/movements/ship` | `inventory.ship.save` |
| POST | `/movements/scrap` | `inventory.scrap.save` |
| POST | `/movements/opening-balance` | `inventory.opening-balance.save` |
| POST | `/movements/production-report` | `inventory.production.save` |
| POST | `/movements/reversal` | `inventory.reversal.save` |
| POST | `/locations` | `inventory.location.save` |
| POST | `/tracking-policy` | `inventory.tracking-policy.save` |
| GET | `/stock-state-labels` | `inventory.stock.view` |
| GET | `/stock-summary` | `inventory.stock.view` |
| GET | `/stock` | `inventory.stock.view` |
| GET | `/stock/:stockKeyId` | `inventory.stock.view` |
| GET | `/ledger` | `inventory.ledger.view` |
| GET | `/locations` | `inventory.stock.view` |
| GET | `/items` | `inventory.material-request.save` |
| POST | `/material-requests` | `inventory.material-request.save` |
| POST | `/material-requests/cancel` | `inventory.material-request.cancel` |
| POST | `/material-requests/issue` | `inventory.issue-production.save` |
| GET | `/material-requests` | `inventory.material-request.view` |
| GET | `/material-requests/:materialRequestId` | `inventory.material-request.view` |
| GET | `/material-requests/:materialRequestId/reservations` | `inventory.material-request.view` |
| GET | `/material-requests/:materialRequestId/history` | `inventory.material-request.view` |
| GET | `/allocations/proposal` | `inventory.allocation.save` |
| POST | `/allocations` | `inventory.allocation.save` |
| POST | `/allocations/release` | `inventory.allocation.cancel` |
| GET | `/allocation-board` | `inventory.material-request.view` |
| GET | `/allocation-board/summary` | `inventory.material-request.view` |

Register with `InventoryModule.register({ databaseUrl, catalogue, resolver, ports })`. Screens use `httpInventoryReadApi` / `listLocations` / `httpInventoryCommandApi` from `@loomtiq/inventory/ui`. A posting refusal of `insufficient_stock`, `route_not_allowed` or `reversal_not_allowed` is HTTP 422 with the field, and so is `request_not_open`, `reservation_not_open`, `issue_exceeds_reservation`, `no_allocation_policy` or `stock_frozen_by_count`; `idempotency_conflict` is 409. The request and allocation routes are in `api/material-request.controller.ts` and `api/allocation.controller.ts`. The board and its summary need the host's optional `businessDateOf` (`InventoryModule.register({ …, businessDateOf })`); without it they refuse with an error naming it, never a guessed date. Proposal asks `inventory.allocation.save`, because it previews what allocate would hold.
