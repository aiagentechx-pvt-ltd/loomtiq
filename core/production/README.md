# production

Tier `core`. Postgres schema `production.*`. Nx tags: `tier:core`, `module:production`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/production`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

Decision: [ADR-0039](../../design/decisions/0039-production-orders.md). The module has its permissions and the tables of recipes and orders so far. It saves, publishes and retires recipe versions, saves, releases, cancels, completes and closes orders, dispenses materials from the line or straight from the store, accepts a new limit for a line, finishes one, adds a line beyond the recipe, returns what was not used, reports the output of an order, reverses one of its postings, and reads orders.

## Glossary

| Term          | Meaning                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recipe        | The list of materials for one output item. It has versions; a published version never changes.                                                          |
| Basis         | How a version states its lines: by quantity, or by percentage of any batch. Never both.                                                                 |
| Base batch    | The batch that the lines of a version by quantity are for.                                                                                              |
| Balance line  | The one line of a version by percentage that takes the rounding difference.                                                                             |
| Stage         | An instruction on a line, in a few words. It is not a routing step.                                                                                     |
| Link          | The lot attribute (inventory's attribute code) that converts a line's unit to base units, and whether to multiply or divide by it. For comparison only. |
| Extra line    | An order line beyond the recipe, with a reason from the pack.                                                                                           |
| Linked line   | A line whose unit only a lot attribute links to the item's base unit, so the order has no base quantity for it.                                         |
| Residue       | What rounding left over when a recipe by percentage was scaled. One line takes it: the balance line, or else the largest.                               |
| Leftover      | What was brought of a lot for an order, less what was used and what went back. Not the residue of rounding.                                             |
| Packed output | Pieces of another item, filled from the order's main output by that item's own recipe.                                                                  |
| Order         | This much of one item, made from one recipe version, with a status of its own.                                                                          |
| Dispensing    | Taking a weighed or counted quantity of stock, at the production place or still in the store, and consuming it against an order line.                   |
| Output        | What an order brings into stock: its main output, any co-products and by-products, and the pieces it is packed in.                                      |
| Tolerance     | The percentage allowed under and over a line's quantity, judged on the total dispensed.                                                                 |
| Variance      | How the dispensed total of a line stands to its limits.                                                                                                 |
| Made line     | A line of an output report that brings in the main output, a co-product or a by-product, and not packed pieces.                                         |
| Packed line   | A line of an output report that fills pieces of a packed item from one lot of bulk.                                                                     |
| Bulk          | The order's main output, before it is packed.                                                                                                           |
| Yield         | What an output brought in, against what was expected of it.                                                                                             |
| Loss          | The bulk consumed in packing beyond the expected quantity.                                                                                              |
| Posting       | A stock movement that names the order as its document.                                                                                                  |
| Reversal      | A second movement that undoes a posting. The first stays as it was.                                                                                     |
| Final figures | Expected, reported and yield of each output, and what packing used of each bulk lot. Stored once, when the order is closed.                             |
| Deviation     | A new limit for one order line, accepted with a reason by somebody who then cannot dispense against it.                                                 |

## Tables

| Table                           | Holds                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `recipe`                        | The item and variant a recipe makes. One recipe for each                                                                                  |
| `recipe_version`                | A numbered version on one basis: by quantity, for a base batch, or by percentage. Its author made it                                      |
| `recipe_line`                   | A material of a version: a quantity or a percentage, as its version's basis says, and its tolerance                                       |
| `recipe_output`                 | What a version brings in, with the share of the batch or the quantity expected                                                            |
| `production_order`              | How much of one item is made, where, by when and from which recipe version                                                                |
| `production_order_line`         | The order's own copy of a recipe line, scaled: exact and rounded, with its limits, and who finished it; or an extra line, with its reason |
| `production_order_output`       | What an order is expected to bring in, packed pieces included. What it brought in is read from inventory                                  |
| `production_order_status_event` | Append-only: every change of an order's status and every reversed posting, and at the close its yield and loss                            |
| `production_order_dispensing`   | Append-only: what was consumed against a line, by which movement, and every reversal of it                                                |
| `production_order_deviation`    | Append-only: each new limit accepted for a line, with its reason. The one with the highest number of each side is in force                |

Recipes belong to the tenant, orders to a branch. A draft's lines and outputs may be rewritten, so the recipe tables are not append-only: the recipe repository refuses a change to a published or retired version, and the order repository writes the lines and outputs of an order only while it is a draft; afterwards it adds extra lines, and writes who finished a line and when, or empties it when a reversal opens the line. The database itself refuses neither.

## Recipe versions

`POST /v1/production/recipe-versions` saves a draft.

- A new recipe is for one item, or one variant of it, and there is only one for each.
- For an existing recipe, a save that names no draft starts the next version. The author may write their own draft over, at the version they read. Naming somebody else's draft starts a new version and leaves theirs.
- A published or retired version is never written over.
- Every item and variant must exist and be active, the main output is the item and variant of the recipe, and the lines must fit the basis (`domain/recipe-basis.ts`).

`POST /v1/production/recipe-versions/publish` opens a draft to orders. Whoever wrote it cannot publish it, whatever rights they have. Older published versions stay open, because an order names the version it uses. `POST /v1/production/recipe-versions/retire` closes a published version to new orders, for good; orders made from it keep it.

`GET /v1/production/recipes` lists the recipes, the newest first, with the newest version of each and the newest that orders may use. The status filter finds a recipe by any of its versions. `GET /v1/production/recipes/{recipeId}` gives one recipe with every version. Items that are inactive by now are still named.

The host gives the module its lookups (`application/ports.ts`), because production does not import master data. They answer inactive records too.

## Scaling and rounding

`scaleRecipe` in `domain/scale-recipe.ts` turns a recipe version into the lines and expected outputs of an order.

- Every figure is an exact decimal until it is rounded once, to the base decimals of its item. A tie goes up: 0.0005 at three decimals is 0.001.
- By percentage, each line is rounded alone. What is then left of the order's quantity, above or below zero, goes to the balance line. Without one it goes to the line of the largest percentage, and to the lowest line number where two are equal. The lines then add up to the order exactly.
- When the item of that line has too few decimals for what is left, or would end below zero, nothing is scaled and the figure is given back.
- By quantity, each line is rounded alone and nothing is left over.
- An order in another unit than the batch, such as grams against kilograms, is scaled in its own unit.

## Limits, yield and loss

- **Limits** (`domain/judge-dispensing.ts`): the percentages of a line applied to its rounded quantity, and cut inwards to the decimals of the item. Ten pieces with 15 percent either way are 9 to 11. An accepted deviation replaces one limit. The total dispensed is judged, never one dispensing alone.
- **Yield and loss** (`domain/yield-and-loss.ts`): the yield is a percentage for each output. The loss is the bulk consumed beyond what the pieces should have taken, and is below zero when they took less. Neither posts stock.
- **Packing is compared for each bulk lot alone.** A bulk line in another unit is compared through the value of the lot: a mass per volume, such as kilograms per litre, or a mass per area. A lot that has no value, zero, or a value of anything else gets no figure; the other lots do.

## Saving an order

`POST /v1/production/orders` saves an order of the active branch as a draft: what it makes, how much, at which production place, by when, from which recipe version, and the items it is packed in. It has no number until its release. Anyone with `production.order.save` may write a draft over; what a released order makes never changes; extra lines may be added.

- The recipe version must be published and make this item and variant. It cannot be retired while the save runs.
- The quantity may be in any unit that converts to the unit of the recipe, and has no more decimals than that unit takes: no half pieces. Pieces of a packed item are counted in its own base unit alone, such as pieces, bags or boxes, and never in a weight.
- The packed items are numbered after the outputs of the recipe, which join them at the release.
- A new order gets the event `saved`. An edit has no event; the audit shows it field by field.
- An order of another branch is not found, also by someone who works in both.

## Releasing an order

`POST /v1/production/orders/release` fixes a draft, in one transaction: the order gets its own copy of the recipe, scaled, a number from the `production_order` series of its company, and one material request in inventory.

- The recipe version must still be published, every item active, the place an active production place, and the needed-by date today or later at the branch. Nothing is numbered or requested before all checks have passed.
- Each packed item brings the lines of its own newest published version by quantity, after the lines of the order's recipe. That version must use the item the order makes, and be for a count of pieces.
- **The request asks for the upper limit of each line**, with the lines of one item and variant added together. Three kinds of line are copied but not requested: one linked by a lot attribute, because only a lot gives its base quantity; the line of a packed item that uses what this order makes; and one whose limit is zero. An order with no other line has no request.
- A release copies at most 2,000 lines, and asks for at most 500 materials.
- The request is raised under the person's own rights, so a release also needs `inventory.material-request.save`.

## Cancelling an order

`POST /v1/production/orders/cancel` withdraws a draft or a released order, with a reason. The reason is kept on the event `cancelled`. In the same transaction the material request is cancelled, which frees the stock held for the order.

- An order that is released or in progress is refused with `order_already_started` once anything was issued, dispensed or reported. A completed, closed or cancelled one is refused with `order_step_not_allowed`. The first refusal names what started the order, or the number of the request that stock was issued against.
- Only the order cancels its material request. The store is refused when it tries. It may still let one hold go; when that happens at the same moment, the cancel answers `write_conflict_retry`, changes nothing and can be sent again.
- A request that is closed already, with nothing issued against it, stays as it is.
- An order with an open request also needs `inventory.material-request.cancel`. A draft does not.

## How an order starts

The first issue, dispensing or output moves a released order to `in_progress`. No person makes that move, and nobody needs a right of production for it.

A store may issue against the request of an order in inventory's own screen. `noteRequestIssued` hears of it: the host wires it to inventory's port `requestIssued`, which runs in the transaction of the issue.

- The first issue writes the event `first_issue` with the movement and the person. Later ones change nothing.
- An issue for an order that is completed, closed or cancelled is refused, and nothing is issued.
- A request that serves no production order is ignored.

## Dispensing against a line

`POST /v1/production/orders/dispense` consumes a weighed or counted quantity of stock against one line. Inventory posts it as a production report with the order as its source document. What is left stays where it is, also in a drum or another handling unit.

Stock that is still in the store is issued to the production place first, in the same transaction. The result lists every movement in the order they were posted.

- **Loose stock:** as much as the order's request holds of it is issued against the request. The rest is issued to production, with the order as its source document. So one dispensing can post three movements. An extra line takes only stock that no request holds, its own order's request included: that one asked for the lines of the recipe. A store that wants held stock used for it lets the hold go first.
- **A handling unit is issued whole**, and only what was dispensed is consumed from it. It counts for the request while the request still asks for the item. After that, for an extra line, or when the unit holds other stock too, it is issued with the order as its source document.
- Stock that another request holds is refused by inventory, and so is stock at a place that nothing is issued from. Nothing is posted then. What inventory refuses about a line of its own is shown at `quantity` when it is about how much, and otherwise at `stockKeyId`.

What is dispensed, from either place:

- **The total of the line is judged, not the single weight:** its dispensings, less their reversals, and this one. A total above the upper limit is refused. A limit that somebody accepted replaces the line's own, and that person cannot dispense against the line.
- Stock on hold is refused whatever the reason, and so is a lot after its last day. That day is compared with today at the branch, not with the date in the request.
- The line of a packed item that uses what the order makes takes no dispensing: it is refused at `orderLineId`. That bulk is used up by reporting the packed pieces ([Packing](#packing)), which also counts its loss.
- The stock must be of the item and variant of the line. Any stock at the production place may be used, also what was brought for another order there.
- A quantity in another unit must come out exactly in the base unit of the item: grams into kilograms do, most pounds do not. The person then enters it in the base unit.
- A line that is linked by a lot attribute has no limits: its dispensings are only added up.
- The caller needs `production.dispensing.save`, and inventory's `inventory.production.save`. For stock in the store they need `inventory.issue-production.save` too.

## Accepting a new limit

`POST /v1/production/orders/accept-deviation` gives one line a new lower or upper limit, with a reason. It moves no stock. What it was accepted for is dispensed or finished afterwards.

- The newest limit of each side is in force. A new upper limit leaves the lower one as it is, and the other way round. Every row is kept as it was written.
- A new limit that would put the lower limit above the upper one is refused with `order_line_limits_reversed`.
- An upper limit below what is dispensed already is accepted: nothing more can be dispensed then.
- The limit must come out exactly in the base unit of the item, with no more decimals than the item has. A line that is linked by a lot attribute has no limits, so it takes none.
- The caller needs `production.dispensing.approve`, and cannot dispense against the line while the limit is in force. Who accepted a lower limit cannot use it to [finish the line](#finishing-a-line) either.

## Finishing a line

`POST /v1/production/orders/finish-line` stores who finished the line and when. Nothing more is dispensed against it, and it takes no new limit, until a reversal opens it again. The order keeps its status.

- A line below its lower limit is refused with `order_line_below_limit`. Accept a lower limit first, or dispense the rest.
- **A line for the bulk of a packed item** is not judged by its limits, because packing draws the bulk and nothing is dispensed against the line. A line that is linked by a lot attribute has no limits. Both are only marked as finished.
- Only the lower limit is judged. The upper one was judged with every dispensing, so an upper limit lowered afterwards does not stop the finish.
- The caller needs `production.dispensing.save`. A line below the lower limit of its recipe is finished by somebody other than the person who accepted its newest lower limit; that person is refused with `order_deviation_accepted_by_self`. From the recipe's lower limit on, no accepted limit is used and anyone with the permission may finish the line.
- **A reversal opens the line again.** When a dispensing of the line is [reversed](#reversing-one-posting) while the order is in progress, nobody counts as having finished it any more. The line takes dispensing and a new limit, and is judged on its new total when it is finished again. The limits that were accepted for it stay in force.

Both need an order that is released or in progress, and a line that is not finished.

## Adding a line beyond the recipe

`POST /v1/production/orders/extra-lines` adds a line for an item that the recipe does not have, such as an adjustment after a failed test. It moves no stock and raises no material request. The line is marked as extra, with its reason, and is dispensed and finished like any other line.

- The reason is one of the codes that the packs give in the topic `production-extra-reasons` (`pack/extra-line-reasons-topic.ts`). When no pack has the topic, every extra line is refused with `order_extra_reason_unknown`.
- An item and variant that a line of the recipe has already, of a packed item too, is refused at `itemId`, naming that line. Dispense against it; more than its upper limit needs an accepted deviation. The line for the bulk of a packed item does not count, because nothing is dispensed against it. A finished line opens only through the reversal of a dispensing, not to take more. So finish a line only when nothing more of its item can be needed, such as after the batch passed its inspection. Another variant of the item may be added.
- The quantity is rounded once to the decimals of the item. It is the most that may be dispensed; more needs an accepted limit. Any less is fine, because no recipe asked for it.
- The order must be released or in progress, and the item and variant active.
- The caller needs `production.dispensing.save`.

## Returning what was not used

`POST /v1/production/orders/return-leftover` takes stock from the production place back to the store, with the order as its source document. The order keeps its status and the line its dispensed total.

- **How much:** what was brought of the item, variant and lot, less what was used and what went back already (`domain/leftover.ts`). It is added up from the movements of the order and of its material request, less their reversals. More is refused with `order_leftover_too_much`. A movement does not say for which line of the order it was made, so two lines of one item share the figure.
- Stock that somebody brought without naming the order does not count. It goes back by the ordinary return of inventory.
- **A handling unit** goes back whole, and the quantity must be all it still holds. It is moved first and checked by the lines of that movement, because its content is locked only by the move. A refusal rolls the move back.
- The order must be in progress or completed.
- The caller needs `production.dispensing.save`, and inventory's `inventory.return-production.save`.

## Reporting output

`POST /v1/production/orders/report-output` brings what the order made into stock. An order may be reported in several parts. All made lines of one report are one movement of inventory: a production report with the order as its source document. It consumes nothing, because the materials were consumed when they were dispensed. Each packed line is a movement of its own ([Packing](#packing)).

- Each line must be an item and variant that the order lists as its main output, a co-product or a by-product. Anything else is refused with `order_output_mismatch`, a packed item in a made line too.
- What inventory refuses about a line is shown at that line of the report, because one report can post several movements. It refuses an unknown or inactive place without naming a line.
- **The report that makes a lot gives it its manufacture date**, the business date of that report. A later report onto the same lot changes no date. An expiry date follows from the shelf life of the item; a report states none.
- **A made line may name a stored lot only when this order made it**, in an earlier part or before an adjustment. A lot that another document made is refused at its lot code, naming the lot and that document, and so is a lot whose origin is not known. This is looked at again after the posting, so two orders that make the same new lot at the same moment cannot share it. When their business dates differ, inventory refuses the second one first, at the manufacture date.
- A report dated after today at the branch is refused, because a lot keeps its date for good. An earlier day is allowed.
- What was reported is not stored in this module. It is read from inventory by the order. The audit names the quantity, the lot code and the movement under each output.
- **Output that needs an inspection is held** (`application/inspect-output.ts`). The host says which items do. It is posted as `quality_hold` with the reason `awaiting_qc`, and only into a place of the type `quality`; the report names the place. It must name its lot, because an inspection is of a lot: a made line without one is refused at its lot code. An inspection request opens in the same transaction. Other output is posted as available.
  - One request covers the handling units of one lot in the report, or the loose stock of one stock key.
  - Its source document is the order, with the first movement line that it covers, because an order reports the same output again: in parts, or after an adjustment.
  - It asks for all that its stock keys hold, not only for what this report added. After an adjustment the earlier part is still there.
  - A lot that quality asked to adjust stays held without a request until the next report of that lot. That report also asks for the rest of the lot: its other handling units join the request, and loose stock at another place gets a request of its own, with that stock key added to the name of the line.
  - One limit: a request takes 500 handling units, so an adjusted lot of more than that cannot be reported again.
  - While a request is open, nothing can be added to its stock keys: not to its handling units, nor loose stock of the lot at the same place. Quality refuses it with `stock_key_under_inspection`, shown at the output lines of that lot with the number of the open request, and nothing is posted. Held stock that was moved after its request opened is still in that request, so nothing can be added to that handling unit, nor to loose stock of the lot where it lies now. Production refuses that itself, with the same code. The refusal is shown at the output line and names the lot, not the request. It goes by the moves of the stock, so an adjusted part of a lot can be refused too, at a place where stock of a request that is still open once lay: decide that request first.
- The caller needs `production.output.save`, inventory's `inventory.production.save`, and `quality.request.save` for output that must be inspected.

## Packing

A packed line of the same route (`application/packed-lines.ts`, `application/pack-output.ts`) fills pieces of an item that the order lists as packed. It names the bulk with how much was drawn, the materials used, and where the pieces went. All is checked and locked before the first posting.

- **One movement for each packed line** uses up the bulk and the materials and brings in the pieces. Inventory counts everything a movement uses as an input of everything it brings in, so two bulk lots never share one.
- **The bulk** must be the item the order makes, available, and not past its last day. Where it lies elsewhere in the branch, a quality place too, inventory's transfer first brings it to the production place: loose stock as much as is drawn, a handling unit whole. Bulk at any other production place is refused, because another order may be filling from it: bring it to the store or to the place of this order first. What is left in the unit stays there, under a new stock key. It goes back by inventory's transfer, because a return of leftovers counts only what was issued.
- **The pieces get the code and the manufacture date of the bulk lot**, not the date of the report. An item that is not tracked by lot gets none. Orders that pack one bulk lot add to one lot of pieces. When a receipt, an opening balance or something unknown made the lot of that code, the packing is refused at the bulk, also when that receipt was reversed: the lot stays its lot. Any production order counts as the maker, whatever bulk it packed. Pieces are counted in the unit of the order. Those that must be inspected are held like other output. Pieces of an item that is not tracked by lot cannot be inspected, so they are refused at the bulk.
- **A material** is a line of that packed item on this order, and its stock lies at the production place. It is judged and stored as a dispensing, so it counts in the total of the line. An empty list says that the materials were dispensed before.
- **What packing used** (`application/packing-use.ts`) comes back for each bulk lot of the order so far: the bulk drawn, what the recipes expect for the pieces, and the loss. It is worked out from the movements that name the order. A reversed one does not count.
- The caller also needs `inventory.transfer.save` when bulk has to be moved.

## Completing and closing an order

`POST /v1/production/orders/complete` ends the production of an order that is in progress. The person decides when all output is reported.

- The main output must have been reported, less what was reversed. Otherwise the answer is `order_main_output_not_reported`.
- No output may still wait for quality: not for an inspection, and not for a new report after quality asked to adjust the lot. Otherwise the answer is `order_output_not_settled`, with the lot. The check covers the whole lot, so two orders that pack from one bulk lot into the same item wait for each other. Output without a lot never waits, because an inspection is of a lot.
- Every line must be finished, an extra line too. Otherwise the completion is refused at `orderId`, naming the lines that are not, such as a line that a reversal opened. Its limits were judged when it was last finished, on its total after any reversal ([Finishing a line](#finishing-a-line)).
- The material request is closed as done, which frees the stock it still holds. A request that was issued in full is closed already. When a store lets one hold go at the same moment, the answer is `write_conflict_retry`, nothing changes and the completion can be sent again.
- A low yield refuses nothing. After the completion the order takes only returns of what was not used, and corrections.
- The caller needs `production.order.edit`, and `inventory.material-request.cancel` while the request is open.

`POST /v1/production/orders/close` ends the review of a completed order. Nothing is posted against it afterwards.

- **The final figures are stored once, on the event `closed`** (`domain/final-figures.ts`): expected, reported and yield for each output, and what packing used of each bulk lot. Until then they are worked out from the movements of the order, because a correction can still change them.
- A posting that was reversed does not count, and neither does its reversal (`domain/standing-movements.ts`).
- When a correction after the completion took back all of the main output, the order is closed too. Its figures then say that nothing was made: a reported quantity and a yield of zero.
- The caller needs `production.order.approve`.

## Reversing one posting

`POST /v1/production/orders/reverse-posting` undoes one stock movement of an order with a second one that names it. Nothing that was posted is changed. It is allowed while the order is in progress or completed, and refused once it is closed.

- The movement must name the order. Any other is refused with `order_posting_mismatch`, also what was issued against the material request: that goes back as a leftover.
- **What was brought to the production place goes back only as far as it was not used**, or other stock of the lot that lies there would go in its place. Reverse the consumption first. Otherwise the answer is `order_leftover_too_much`. All bulk of a lot that the order packed counts as used, also what was made at the place: bulk that this leaves there goes back by inventory's transfer.
- Output with an open inspection is refused with `order_output_under_inspection`. After quality asked to adjust a lot, nothing is open and its report can be reversed, unless stock of the lot at that place was taken away before, also that of an earlier report.
- **Held output goes back only while no held stock of its lot at that place was taken away.** All reports share one stock key, so once quality released or rejected part of it, or part was moved, nobody can tell whose stock is left. The same goes for the pieces that two orders packed from one lot of bulk. The reversal is refused at `movementId`, and quality decides about the rest.
- Output that quality released has another stock key than the one it was reported into, so its report can no longer be reversed: inventory finds not enough stock. A wrong quantity that is found after the inspection is put right by a count.
- Inventory refuses a movement that was reversed already, a reversal, and stock that is no longer there. What it says about a line is shown at `movementId`.
- Each dispensing of the movement gets a reversal row (`production_order_dispensing.reverses_id`), which takes it off the total of its line.
- **While the order is in progress, a finished line that the movement was dispensed against opens again**, also when the rest is still within its limits ([ADR-0039](../../design/decisions/0039-production-orders.md), its amendment). The order completes only after it is finished once more. The audit keeps who had finished it.
- **On a completed order the line stays finished**, because nothing can be dispensed against it any more. What is short then shows in the variances, for the person who closes the order.
- One call undoes one movement. A packing whose bulk was moved first is two, and its report comes first.
- A completed order takes no new output, so a wrong report is reversed and reported again before the completion.
- A lot stays the lot of the order that made it, with its manufacture date, also when that report is reversed. When the code was a mistake, the right output is reported under another code.
- The order keeps its status and gets a new version and the event `posting_reversed`, so nobody closes it on figures read before.
- The caller needs `production.order.edit` and `inventory.reversal.save`.

## Reading orders

`GET /v1/production/orders` gives one page of the orders of the active branch, the newest first, by number, status and needed-by date. `GET /v1/production/orders/{orderId}` gives one order. Both need `production.order.view`.

- **A draft shows what a release would copy now** (`application/order-preview.ts`): its lines have no id. A release refuses a recipe that it cannot use, for example of a packed item without one; the preview leaves its lines out, so a draft always opens. When the rounding difference fits no line, nothing is scaled: `lines` is empty, `outputs` has the packed items alone, and `residue` names the line of the recipe. An order that was cancelled as a draft shows the same preview.
- A line shows what it asks for, exact and rounded, the limits in force with the deviation behind each, and the total dispensed less what was reversed.
- **Yield and loss are worked out from the movements of the order until it is closed.** From then on they are the stored ones.
- `postings` are the stock movements that name the order. `reversedBy` names the movement that undid one. What the material request brought is not among them.
- The read holds the order as `for share`, so it shows one state and waits for a command that is writing.

## Screens

The screens are in `ui/`, the project `core-production-ui`, and are imported as `@loomtiq/production/ui`. They follow the base admin pattern; there is no mockup.

- `RecipeListScreen` lists the recipes with their published and newest versions. `RecipeScreen` shows one recipe with all its versions.
- `NewRecipeScreen` writes the first version of a recipe. `RecipeScreen` writes the next one, writes a draft over (its author only), and publishes or retires a version. Both use `RecipeVersionForm`.
- `OrderListScreen` lists the orders of the branch, `NewOrderScreen` drafts one from a published recipe version, and `OrderScreen` shows one order. A draft has no number and shows the preview the server scaled. A released order shows what was dispensed against the limits, the yield, the loss, the stock movements and the status history. An order cancelled as a draft shows only its history.
- `OrderScreen` also offers what the person may do by the order's status: release, complete, close or cancel it, accept a deviation on an open line, finish a line, and reverse a stock movement. Each is one dialog that sends one command. Reversing also needs `inventory.reversal.save`, and cancelling an order with a material request `inventory.material-request.cancel`.
- The recipe form links a material to a lot attribute only by quantity, and lets one take the rounding difference only by percentage, as the server does.
- A screen takes the `grants` of the signed-in person. Without the view permission it reads nothing and says "No access".
- `ProductionApi` is the port to the server: `httpProductionApi` for the app, `MemoryProductionApi` in stories and specs.
- The host passes `findItems`, because production reads no other module's data. Without it, for a person who may not search the items, the list has no filter by item.
- The host also passes `writing`, what a form offers: items and units, and for an order also places (`findPlaces`). Without it `RecipeScreen` and `OrderScreen` offer no form.
- Drafting an order also needs `production.recipe.view`, because an order names a published recipe version.
- A unit link shows the code of the lot attribute: the recipe carries no label of it.

## Permissions

| Key                             | Allows                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `production.recipe.view`        | Reading recipes and their versions                                                                    |
| `production.recipe.save`        | Writing a draft version                                                                               |
| `production.recipe.approve`     | Publishing a version somebody else wrote, and retiring one                                            |
| `production.order.view`         | Reading orders                                                                                        |
| `production.order.save`         | Drafting an order                                                                                     |
| `production.order.edit`         | Completing an order, and reversing one of its postings                                                |
| `production.order.approve`      | Releasing and closing an order                                                                        |
| `production.order.cancel`       | Cancelling an order nothing was posted against                                                        |
| `production.dispensing.save`    | Dispensing materials, finishing a line, adding one beyond the recipe, and returning what was not used |
| `production.dispensing.approve` | Accepting a deviation; the same person cannot then dispense or finish the line with it                |
| `production.output.save`        | Reporting output                                                                                      |

The stock postings inside these commands also need inventory's own keys, and an inspection request needs quality's.

## Troubleshooting

| Symptom                                                     | Likely cause                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `module-boundary.spec.ts` lists a file under TC3 or TC4     | The file imports below another module's `index.ts`, or inventory imports production                                                                                                                                                                                                                                                                                      |
| `isolation-guard.integration.spec.ts` lists a table         | No spec gives the table to `defineTenantIsolation` or `defineAppendOnlyTenantIsolation`, or the call does not start its line with `name`, `schema` and `table` in that order                                                                                                                                                                                             |
| A request answers `port_not_wired`                          | The host did not pass the port it names to `ProductionModule.register`                                                                                                                                                                                                                                                                                                   |
| A release answers "The quantity is too small for line …"    | The line comes to nothing at the decimals of its item, or the rounding of the other lines used up the balance line. Order more, or use an item that is kept to more decimals: those of an item never change                                                                                                                                                              |
| A part of a lot stays on hold and has no inspection request | It was adjusted, and an open request names a stock key that it had before. `uninspectedStockOfLots` follows the earlier stock keys without their order, so it can leave out too much. That is accepted: a second request could release what the first one failed. The next output report of the lot opens a request for it, once no open request names one of those keys |
| `module-boundary.spec.ts` lists a file under TC5            | The file uses an industry word; the list is `industryWords` in that spec                                                                                                                                                                                                                                                                                                 |
