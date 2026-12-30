# shipping

Tier `core`. Postgres schema `shipping.*`. Nx tags: `tier:core`, `module:shipping`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/shipping`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

| Term               | Meaning                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dispatch           | A customer document: the stock that leaves in one vehicle, made `ready` with its gate pass and `shipped` at gate-out. Table `shipping.dispatch`.                                                        |
| Dispatch line      | One row per stock key shipped, as it was when the dispatch was made: item, place, variant, lot, quantity and unit, and the handling unit that holds it. Insert-only.                                    |
| Handling unit      | A package, pallet or similar that holds stock. A dispatch line names the unit that holds its key (`unit_*`) and the unit the clerk named (`named_unit_*`, an outer unit).                               |
| Customer reference | The customer's order number, as text: there is no sales order yet.                                                                                                                                      |
| Delivery note      | The paper that travels with the goods. A dispatch keeps only its number, as optional text (`delivery_note_ref`). Not the dispatch note, which this module prints and which carries the dispatch number. |
| Outbound gate pass | The pass the vehicle shows at the gate. Its number comes from the shared gate pass series; its code is `dp-` and a UUID, and the QR holds it.                                                           |
| Pass number        | The number of the outbound gate pass. Unique per tenant.                                                                                                                                                |
| Ready              | A dispatch that is numbered and has its pass, and has not gone through the gate.                                                                                                                        |
| Shipped            | A dispatch whose stock was posted out at gate-out. It has the instant, the person and at least one movement id (loose stock, whole units, or both).                                                     |
| Cancelled          | A dispatch withdrawn while `ready`, with a reason. Its lines and numbers stay, and its pass is refused at the gate.                                                                                     |
| Gate-out           | The moment the guard records the dispatch leaving. Needs `shipping.gate-out.save`.                                                                                                                      |
| Expiry date | The last day a lot may be used. The lot is expired from the next day. |
| Pick order | An item's stock at one place in the order to take it. The host's page passes the read as `loadOrderedStock`; without it, or when the policy gives no order, the dispatch form shows no expiry dates. |
| Short life | The tag on stock that is expired or has less life left than a dispatch needs. It stays in the list and cannot be taken. |
| Dispatch minimum | The least life a lot must have left on the day it is judged. The item's own replaces the tenant's, and exactly the minimum is enough. |

`createDispatchCommand` (`application/create-dispatch.ts`) needs `shipping.dispatch.save`. It checks the stock through the ports, refuses expired and short-life lots on the dispatch's business date (ADR-0038, `application/dispatch-life-check.ts`), numbers the dispatch and its pass last, and stores the dispatch `ready` with one line per stock key. There is no hold on the stock: the soft check counts the other ready dispatches.

`recordDispatchGateOutCommand` (`application/dispatch-gate-out.ts`) needs `shipping.gate-out.save`. It locks the dispatch, checks that each named unit still holds the keys and quantities on the dispatch, checks the life of every lot again on the branch's date that day, takes the units (each with its dispatch lines as the expected contents, which the owner of stock compares again under its own lock) and then the loose lines out through the ports and marks the dispatch `shipped`, all in one transaction. The two nested command ids come from the gate-out's own id, so a retry sends the same ones.

`cancelDispatchCommand` (`application/cancel-dispatch.ts`) needs `shipping.dispatch.save`. It takes the dispatch id, the `expectedVersion` the clerk read (the sheet and list rows carry `version`) and a reason. It locks the dispatch row, the one gate-out locks, so of a cancel and a gate-out sent together one wins and the other is refused. It refuses a `shipped` dispatch (`dispatch_already_shipped`) and a `cancelled` one (`dispatch_cancelled`) before it compares the version. Creating a dispatch holds no stock, so cancelling releases nothing in inventory: the dispatch stops counting once its status changes. One audit row holds the status change and the reason.

Reads (`application/read-dispatches.ts`) take a `ShippingReader` (the controller checks `shipping.dispatch.view`): `readDispatches` (newest 100, optionally of one status, with line and unit counts from one grouped query), `readDispatch` (the sheet, null when not in scope), `lookupDispatch` (exact pass code, then pass number, then dispatch number) and `readReadyDispatchesOfStock` (id and number of the ready dispatches with a line of one stock key, so a screen can warn before that stock moves). It answers for one key only: before a whole unit moves, ask for every key in it and in the units nested inside it. The reader carries `personNames`, because a dispatch keeps only its creator's id, and `branchNames`, for the branch the goods leave from: the host wires both. A branch renamed later shows its new name. A named unit's type is not stored, so the sheet shows its id and code only.

`listGatePasses(tx, page)` gives the host the outbound passes of one branch, newest issued first, after a pass the caller names, with the customer, the dispatch, `isCancelled` and when the vehicle left. The gate's register reads it through a port; it has no route.

## Routes

`ShippingModule.register({ databaseUrl, catalogue, resolver, ports, businessDateOf, personNames, branchNames, pool, db })`. Every route needs a signed-in user with an active branch (otherwise `AUTH-006`); the command factories close over that branch, never a body field. The controller asks for the business date before create and gate-out start, because the host reads it over a connection of its own; asked inside the command's transaction, it could use up the pool. A coded `ShippingRefusal` is sent as HTTP 422 with its own code; any other write error keeps its status (an id sent again with another body is 409 `idempotency_conflict`).

| Method | Path                               | Permission               | Answers                                  |
| ------ | ---------------------------------- | ------------------------ | ---------------------------------------- |
| POST   | `/v1/shipping/dispatches`          | `shipping.dispatch.save` | The new dispatch's number and pass       |
| GET    | `/v1/shipping/dispatches`          | `shipping.dispatch.view` | The newest 100, optionally of one status |
| GET    | `/v1/shipping/dispatches/lookup`   | `shipping.gate-out.save` | The dispatch for `?code=`, or null       |
| GET    | `/v1/shipping/dispatches/by-stock-key` | `shipping.dispatch.view` | The ready dispatches for `?stockKeyId=` |
| GET    | `/v1/shipping/dispatches/:id`      | `shipping.dispatch.view` | The sheet, or 404                        |
| POST   | `/v1/shipping/dispatches/gate-out` | `shipping.gate-out.save` | The movement ids and the instant shipped |
| POST   | `/v1/shipping/dispatches/cancel`   | `shipping.dispatch.save` | The dispatch id and its new version      |

`lookup` and `by-stock-key` are declared before `:dispatchId` in the controller, or Nest would take them as an id.

Permission keys: `shipping.dispatch.view`, `shipping.dispatch.save`, `shipping.gate-out.save`.

## Ports

`ShippingPorts` (in `application/ports.ts`) is what the host wires: `companyOfBranch`, `describeStockLines`, `describeHandlingUnits`, `describeStockLife` (each key's lot, expiry date and the item's own dispatch minimum), `dispatchMinimumLife` (the tenant's, asked only when a key has an expiry date), `lockStockToShip` (all the stock of a dispatch that posts twice, before its first posting), `shipStock` and `shipUnits`, and `entryDecimals` (how many decimals a loose quantity may have at the branch, read once per create, as inventory's port of the same name; for a code the unit list lacks the standard unit table decides). A dispatch is held to the limit when it is made; its gate-out does not check the quantities again, so connecting the branch in between stops no loaded truck. The describe results are shipping's own structural types that match what inventory returns, so the host passes them straight through. `ShippingRefusal` is exported so the host can rethrow a nested inventory refusal as `dispatch_stock_gone` (too little stock), `dispatch_place_counting` (a stock count freezes the place) or `stock_expired` (a lot expired between the check and the posting).

## Troubleshooting

| Symptom                                                    | Likely cause                                                                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Insert refused with `dispatch_shipped_chk`                 | A `shipped` dispatch lacks its instant, person or movement id, or a `ready` or `cancelled` one has them                                |
| Insert refused with `dispatch_pass_code_chk`               | The pass code is not `dp-` and a lowercase UUID                                                                                        |
| Insert refused with a unique violation on a pass or number | The number, pass number or pass code is already used in the tenant                                                                     |
| Update or delete of a line refused with 42501              | `dispatch_line` is insert-only: the app role has no UPDATE or DELETE on it (`migration.json`)                                          |
| Many creates or gate-outs at once wait 10 seconds, and some fail | A host port opens a transaction of its own inside the command, so the connection pool runs out. Ask the host in the controller, before the command starts |
| Create refused with `stock_line_not_found`                 | The stock key has no stock in this branch (unknown id, or another branch's)                                                            |
| Create refused with `stock_in_handling_unit`               | A loose line names a key that sits in a unit: name the unit instead                                                                    |
| Create refused with `stock_not_dispatchable`               | The key is not `available`, or its place is not storage or staging                                                                     |
| Create refused with `quantity_not_in_base_unit`            | The loose quantity is not in the item's base unit                                                                                      |
| Create refused with `unit_not_found`                       | The unit id is unknown, or belongs to another branch                                                                                   |
| Create refused with `unit_not_dispatchable`                | The unit is empty, or its stock is in more than one place, not storage or staging, held or partly reserved                             |
| Create refused with `unit_inside_named_unit`               | The unit sits inside another unit named on the same dispatch: name only the outer one                                                  |
| Create refused with `stock_on_other_dispatches`            | Free stock (on-hand less reserved less ready dispatches) is below the quantity, or the unit is already on a ready dispatch             |
| Create refused with `quantity_too_precise`                 | The loose quantity has more decimals than its unit allows, or than the external system of a connected branch keeps (trailing zeros do not count; all of an old fractional balance may still go) |
| Create refused with `unit_not_mapped` | The branch is connected to an external system that has no mapping for the unit of a loose line. Map the unit |
| Create refused with `dispatch_too_many_keys`               | The loose lines and the keys inside the named units together pass 500: make two dispatches                                             |
| Create or gate-out refused with `stock_expired` | The lot is past its expiry date, its last day of use, on the day of the dispatch (create) or on the branch's date (gate-out). Cancel a waiting dispatch and make a new one without that lot |
| The dispatch form says the expiry order could not be loaded | The pick order read failed. The stock can still be taken; the server checks its life again when the dispatch is made |
| A scanned unit shows no expiry date | It holds no lots, the policy gives no order, or it stands inside a larger unit: the pick order names only the outer one |
| Create or gate-out refused with `dispatch_life_too_short` | The lot has less life left than the item's own dispatch minimum, or else the tenant setting `shelf_life.dispatch_min_life_amount`, asks for. A dispatch that waited can pass the limit: cancel it and make a new one with a later lot |
| Create refused with `number_taken` | Another dispatch has this dispatch or gate pass number, because two companies' series print the same numbers. Save this company's series with other fixed text in its template |
| Create refused with `WRITE-001` naming a document type     | The company has no `dispatch` or `gate_pass` number series                                                                             |
| Sheet or lookup fails with "has no name to show"           | The host's `branchNames` port gave no name for the branch: org leaves out one the caller cannot see                                    |
| Gate-out refused with `dispatch_not_found`                 | The id is unknown, or the dispatch belongs to another branch                                                                           |
| Gate-out refused with `dispatch_already_shipped`           | The dispatch has gone through the gate, perhaps a moment ago from another device                                                       |
| Gate-out or cancel refused with `dispatch_cancelled`       | The dispatch was cancelled: its pass is no longer valid                                                                                |
| Cancel refused with `WRITE-003`                            | The dispatch is not at the version the clerk read: read it again                                                                       |
| Gate-out refused with `dispatch_unit_changed`              | A named unit was shipped, emptied, packed, unpacked or partly scrapped since the dispatch was made: make a new dispatch                |
| The same code for a unit that only moved                   | Moving a whole unit to another place gives it new stock keys, so it counts as changed: make a new dispatch                             |
| The same code, naming units that changed while it waited   | Another posting touched the units at that moment: a second scan may pass                                                               |
| Gate-out refused with `dispatch_stock_gone`                | The host's ship port found too little unreserved stock at a listed key, perhaps taken while gate-out waited                            |
| Gate-out refused with `dispatch_place_counting`            | A stock count freezes the place a listed key sits on: wait until the count is posted or cancelled                                      |
