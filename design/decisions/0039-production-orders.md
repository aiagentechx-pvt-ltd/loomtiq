# ADR-0039: Production orders in core: recipes, status, issues and output

|           |                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 25 Dec 2026**: D1 to D7 as written, and the default for every question in "Decisions on open questions"; the amendment to ADR-0026 (row 7) was accepted with it. **An amendment is proposed, 29 Dec 2026** (at the end): finished lines, and what a reversal does to one                                                                                                |
| Builds on | [ADR-0002](0002-tiers-platform-core-editions.md) (`production` is a core module), [ADR-0008](0008-idempotent-commands.md) (command ids), [ADR-0019](0019-plan-entitlements.md) (modules by plan), [ADR-0026](0026-quality-and-inspection.md) (quality decides, inventory posts), [ADR-0028](0028-inventory-tracking-m2.md) D5 and D8 (units, genealogy), [paints edition plan](../paints-edition-plan.md) §6 and §7 |
| Changes   | [Inventory design §10.2](../inventory-design.md#102-edition-modules-code-on-top-of-the-core): formulas, co-products and batch release move from the paints edition to core. Only tinting stays there. Amends ADR-0026 (its amendment of 25 Dec 2026; row 7 of "What must exist first"). Moves ADR-0028 D12's genealogy by production order to this module                                                           |
| Unblocks  | Lane P of the paints edition plan                                                                                                                                                                                                                                                                                                                                                                                   |

## Context

Factories make things to an order: this much of that item, from this list of materials. loomtiq can post the stock movements of production but has no order that asks for them. What the code does today, checked in the repository:

- **ADR-0002 lists `production` among the core modules. No `core/production` folder exists.**
- **Inventory has the movements.** A material request reserves stock for a production place. `issueAgainstRequestCommand` and `issueToProductionCommand` move it there. `productionReportCommand` takes consumed stock out of a production place and brings produced stock in.
- **The report can already name an order.** Its source document is required: a type, a code, and an id that may be empty. ADR-0028 D8 reads genealogy "by production order" from that document, so gap G3 needs no table change.
- **A produced line has no lot.** It carries a handling unit but always posts `lotId: null` and no status reason (`core/inventory/application/post-production.ts`). `madeFrom` and the genealogy table of ADR-0028 D8 are not built either.
- **An issue cannot take part of a handling unit** (ADR-0028 D5). A 200 kg drum moves whole or is unpacked first. A request refuses more than it asked for, except by whole units, and closes only when every line is fully issued. It can be cancelled with a reason, which frees its holds, but not closed as done with less.
- **A request refuses the same item and variant twice.**
- **Consumption accepts held stock.** The `production` movement type allows `quality_hold`.
- **Quality inspects what a goods receipt brings, or a manual or imported request.** It has no source for production output. It releases or rejects, asks for the stock to be in a quality place, and does not accept a variant.
- **A movement with a source document cannot be reversed** (`post-reversal.ts`).

**The contradiction this ADR settles.** Inventory design §10.2 gives the paints edition "formulas with co-products and by-products, batch QC release, tinting". But pharma, food, brewing and aqua processing need recipes, orders and batch release too. By ADR-0002's own test, a concept that a second industry needs with other data is core. Batch release is already core (ADR-0026).

## Decision

### D1. A new core module, `core/production`

- It owns recipes, orders and their status. The module generator makes it.
- It imports inventory only through its `index.ts`. **Inventory never imports it.** The link is the source document on the movements: type `production_order`, the order's id and code. An issue against the request names the request instead, and the request names the order (`forDocument`).
- It writes no stock table and keeps no balance. Its commands call inventory's commands in one transaction, under the caller's own rights. Each nested command id is derived from the outer one, so a retry posts once (rule 11).
- Inventory refuses the document type `production_order` from its own public routes, so nobody can post against an order around its checks.
- **These stay edition code:** cut dockets, markers, bundle routes, sewing line plans, and tinting. Only one industry has each of them.

### D2. A recipe is versioned, and a published version never changes

- A recipe belongs to one output item. Its versions are `draft`, `published` or `retired`. A change is a new version (rule 7). Publishing needs the approve permission, and the person who wrote the version cannot publish it.
- **A version has one basis, never both:**
  - **by quantity:** each line states a quantity for a stated base batch, such as per 1 piece or per 1,000 kg;
  - **by percentage:** each line states a percentage of the batch, and the lines sum to exactly 100. Every line's base unit must be of the batch's dimension.
- A line names an item, optionally a variant, a stage label and a tolerance: the percentage allowed under and over. The same item may appear at two stages.
- **A stage is an instruction, not a posting.** It orders the lines on the screen.
- A version lists its outputs: one **main output**, and any **co-products** and **by-products**, each with an expected share of the input or a quantity. Every output may name a variant.
- In a version by percentage, one line may be marked as the **balance line** (D3).
- A recipe is tenant data. It is not a pack.

### D3. An order copies its recipe version and scales it exactly

- An order names the output item, optionally its variant, the quantity, the production place, the needed-by date and the recipe version. The material request takes the same needed-by date. On release it copies the version's lines and outputs. A later version never changes an open order.
- Scaling multiplies exact decimals. Each line is rounded once, to its item's base decimals.
- **By percentage, the rounding residue is shown and has a home:** the balance line takes it, or the largest line where none is marked. The lines then add up to the order's quantity exactly. Release is refused when the residue, in that line's base unit, does not fit its item's base decimals exactly.
- By quantity, each line is rounded on its own. The lines have different units and no sum, so there is no residue to place. The exact figure and the rounded one are both shown.
- An order takes its number from its own numbering series when it is released, not while it is a draft.

### D4. Six statuses

| From                | To            | When                                                                                                                     | Permission                 |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| (new)               | `draft`       | The order is saved                                                                                                       | `production.order.save`    |
| `draft`             | `released`    | Lines copied, number taken, material request raised                                                                      | `production.order.approve` |
| `released`          | `in_progress` | By itself, at the first issue, dispensing or output, whichever comes first                                               | (that command's own)       |
| `in_progress`       | `completed`   | All output is reported, and none of it still waits for an inspection or an adjustment. The rest of the request is closed | `production.order.edit`    |
| `completed`         | `closed`      | Somebody reviewed the variances. Nothing more can be posted against the order                                            | `production.order.approve` |
| `draft`, `released` | `cancelled`   | Nothing was issued, dispensed or reported. The request is cancelled and its stock freed                                  | `production.order.cancel`  |

- **How the order learns of an issue.** A store may issue through inventory's own screen, against the request. Inventory calls a "request issued" port in the same transaction, as master data does for items (ADR-0027 decision 4), and the host wires production to it. Inventory still imports nothing. Cancelling locks the order and the request, and checks that nothing was issued.
- No other move is allowed, and none goes back. A correction reverses one posting of the order, with a reason, and needs `production.order.edit`. Between `completed` and `closed`, only returns of leftovers and corrections are accepted, not new dispensing or output.
- Every move is a row in a status history, with who, when and why.

### D5. Materials: move by request, judge what is dispensed

- **Release raises one material request** for the order's production place, with repeated items added together, because a request takes each item once. It asks for each line's upper limit. Allocation, picking and the issue commands work as they do today.
- **Dispensing** takes a weighed or counted quantity from a scanned lot at the production place and posts it as consumption against one order line. For loose stock still in the store, the same command first issues it: against the request where the request holds that stock, and otherwise by `issueToProductionCommand` with the order as its source document. The second way covers an extra line, a quantity accepted above the limit, and a lot the request did not reserve. For a container that moved whole, only the dispensed part is consumed. The rest stays in it, or goes back by a return.
- **The tolerance is judged once, on the total dispensed against the line,** never on what was moved. A 200 kg drum brought for a 37 kg line is not an error.
- Dispensing above the upper limit is refused, and so is marking a line as finished below the lower limit.
- **A deviation is accepted first, then used.** A person with `production.dispensing.approve` records the new limit for that line with a reason. The next dispensing, or finishing the line, is judged against it. The person who accepted a deviation cannot dispense against it.
- **Dispensing beyond the recipe** adds a new line to the order, marked as extra, with a reason code from a pack topic. An adjustment after a failed test is such a line (the ADR-0026 amendment of 25 Dec 2026).
- Dispensing refuses expired stock and any stock in `quality_hold`, whatever its reason, before anything is posted. The check is in this module. Inventory's own production report keeps accepting held stock, as today. The expiry half follows ADR-0038.

### D6. Output: reported against the order, held until quality releases it

- **Output is a `productionReport` against the order.** Co-products and by-products are more produced lines. An order may be reported in several parts.
- **Output of a lot-tracked item gets a lot.** The report that makes the lot sets its manufacture date, from the report's business date. A later report onto the same lot states no date, because a lot's dates never change.
- **Output that needs inspection** goes to a quality place, held as `awaiting_qc`, and an inspection request opens with the order as its source, through a port the host wires, as a goods receipt does today. A failed test keeps it held. An adjustment (D5) followed by a report of the added quantity on the same lot opens a new request, and every earlier run stays.
  - **This path is the ADR-0026 amendment of 25 Dec 2026**, accepted with this ADR. It applies to production output only: a failed goods receipt still releases nothing at the level that failed.
- **Packing is output too.** Here **bulk** means the order's main output before it is packed. The order may list packed outputs: an item, a variant and a count. Each copies the packed item's own recipe, by quantity: per piece, so much of the bulk item, one container, one label.
  - The bulk lot is released by quality, moved to the production place and consumed there. The pieces come in as produced lines.
  - **A packed lot keeps the bulk lot's code and manufacture date.** Its expiry follows from that date (ADR-0038).
  - The bulk line may be stated in another unit, such as litres per piece. The recipe line then names the lot attribute that links the two units, and whether to multiply or divide by it, and the order works out the expected base quantity from the lot's measured value. This is a figure for comparison. The posting stays in base units, so it does not need ADR-0037.
- **Yield is output against expected, per output.** Loss is bulk consumed beyond the expected quantity. Both are shown and kept with the order. Neither posts stock by itself: material that is gone was already consumed.
- **Genealogy** follows the order (ADR-0028 D8): everything dispensed into a bulk lot is an input of it, and the bulk lot is an input of each packed lot. A report that has both sides is exact to that report.

### D7. The module is optional

The module is one feature in the plan (ADR-0019). A tenant that only stores and sells does not carry it: no menu, no routes, no request to anyone. Inventory's own production movements stay available without it, so a floor system can still report, under a document type of its own (D1).

## Decisions on open questions

The owner and the CTO office accepted every default below on 25 Dec 2026.

| #   | Question                                            | Default                                                                                |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Q1  | A recipe by quantity and by percentage at once      | No. One basis per version (D2)                                                         |
| Q2  | Where the rounding residue goes                     | By percentage: the balance line, else the largest line. By quantity there is none (D3) |
| Q3  | Tolerance on what is moved, or on what is dispensed | Dispensed (D5)                                                                         |
| Q4  | May the author of a recipe publish it?              | No, as with a failed lot's concession in ADR-0026                                      |
| Q5  | Packing on the same order, or a second one          | The same order (D6). A second order works too, for stock packed later                  |
| Q6  | A fall in the yield                                 | Shown at completion. No limit refuses it                                               |
| Q7  | A wrong weight already posted                       | A host-only reversal for the order's own movements. See "What must exist first"        |
| Q8  | An order with no recipe                             | Refused at release. Rework without a recipe is an extra line on the original order     |

## Consequences

- **New module, by the generator,** with its permissions, plan feature and menu.
- **Tables:** `recipe`, `recipe_version`, `recipe_line`, `recipe_output`, `production_order`, `production_order_line`, `production_order_output`, `production_order_dispensing`, `production_order_deviation` and `production_order_status_event`. Each has `tenant_id`, forced row-level security and a place in the two-tenant isolation suite (rule 1).
- **Permissions:** `production.recipe.view`, `.save` and `.approve`; `production.order.view`, `.save`, `.edit`, `.approve` and `.cancel`; `production.dispensing.save` and `.approve`; `production.output.save`. The nested postings also need inventory's own keys.
- **Contracts:** commands to save, publish and retire a recipe version; to save, release, complete, close and cancel an order; to dispense, accept a deviation, finish a line, add an extra, report output, and reverse a posting of the order. Each has a `commandId` (rule 11). Reads for the recipe list and detail, and for the order list and detail with its variances.
- **Events:** `production.order_released.v1`, `production.order_completed.v1`, `production.order_closed.v1`, `production.order_cancelled.v1`, and `production.output_reported.v1`. Nothing in this ADR waits for them. Each outbox today belongs to its own module: inventory's is tied to movements and workforce's to employees. Production's own outbox table comes with the first reader.
- **Movements:** the order reference is not missing on reports. The source document carries it.
- **Pack:** one new topic, the reasons for an extra line.
- **Inventory design §10.2** changes: the paints row keeps tinting only. The design is changed to match in #1395.
- **Screens:** recipes and orders follow the base admin pattern, with no mockup. Dispensing and packing on the field app need designs.
- **Apparel behaves as today.** Its floor keeps posting through inventory until it uses the module.

### What must exist first

The code does not have these, and the plan does not list them all. Each is neutral, small and needs its own issue before the order can use it:

| #   | Gap                                                                                                                                                                     | Module                                     | Needed for                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------- |
| 1   | A lot, its dates and a status reason on a produced line; a trace that follows the source document (ADR-0028 D8, not built yet)                                          | inventory                                  | D6                               |
| 2   | Close a partly issued material request as done, not as cancelled, and free what it holds                                                                                | inventory                                  | D4                               |
| 3   | A "request issued" port that inventory calls and the host wires                                                                                                         | inventory                                  | D4                               |
| 4   | Reverse a movement of a source document, only through the module that owns it                                                                                           | inventory                                  | D4 (corrections), Q7             |
| 5   | An inspection source for production output, and inspection of a variant. ADR-0026's answer Q4 limits the first version to incoming goods and retests, so this widens it | quality                                    | D6                               |
| 6   | Write a measured result to the lot's attribute (ADR-0026 decision 7). Inventory's command exists; quality does not call it yet                                          | quality                                    | D6, expected quantity of packing |
| 7   | A disposition that keeps a failed lot held for an adjustment. Today a decision releases or rejects                                                                      | quality; ADR-0026 amendment of 25 Dec 2026 | D6                               |
| 8   | The units of #143, such as kilogram per litre, so a lot can hold the value that links two units                                                                         | platform                                   | D6, expected quantity of packing |
| 9   | A goods receipt that passes its lot to inventory (ADR-0038, Consequences)                                                                                               | purchasing                                 | D5, bought materials by lot      |
| 10  | Refuse the document type `production_order` on inventory's public routes                                                                                                | inventory                                  | D1                               |

Until one is built, only the decisions beside it wait. D2 and D3 need none of them, and D1 needs only row 10.

### Tested against the industries

| Industry                        | What the decisions give                                                                                                                                                                                                                                                                            | What stays open                                                                                                                                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paints                          | D1, D2: a batch by percentage. D3: 1,000 kg scaled exactly. D4: one order from mixing to filling. D5: weighed lines, additions after a failed test. D6: filling is packing, with its loss. D7: switched on                                                                                         | Tinting is edition code                                                                                                                                                                 |
| Apparel cutting and sewing      | D1: dockets, routes and line plans stay edition code. D2, D3: a recipe per piece. D4: one order per stage. D5: rolls move whole, end-bits return. D6: bundles are units; no inspection hold unless asked. D7: optional                                                                             | An order has many sizes and colours, and each may need its own trims. One recipe per variant is too many. The apparel order module needs its own decision on how it hands lines to core |
| Brewing                         | D1 to D5: a recipe by quantity, several reports over days. D6: spent grain is a by-product; kegging is packing. D7: switched on                                                                                                                                                                    | A tank where lots blend (G8)                                                                                                                                                            |
| Food                            | D1 to D5: a recipe by percentage or quantity. D6: portions and trimmings as co-products. D7: switched on                                                                                                                                                                                           | Catch weight (G9 part 2)                                                                                                                                                                |
| Pharma                          | D1, D2: version control, with a second person to publish. D3 to D5: weighing within tolerance, a second person for a deviation. D6: held until released; blisters are packing. D7: switched on                                                                                                     | Assay-corrected weight: ADR-0037 converts activity units, and the correction itself is not built. Signatures (G19). Lot hold (G14)                                                      |
| Aqua processing                 | D1, D2: taking apart is a recipe with one input and many outputs. D3: scaled from the output the planner expects. D4, D5: one lot issued whole. D6: size grades as co-products, heads and shells as by-products, yield against each share; chilled and frozen are different items. D7: switched on | An order scaled from its **input**, because the catch decides the output. Catch weight on outputs (G9 part 2)                                                                           |
| E-commerce and a pharmacy chain | D7: switched off, so D1 to D6 do not apply                                                                                                                                                                                                                                                         | Kitting is out                                                                                                                                                                          |

### Not in this change

- **Scheduling, capacity and MRP** (material requirements planning).
- **Costing.** Yield and loss are quantities here, never money.
- **Routings, work centres and operations.** The platform plan puts work centres in this module later.
- **Subcontracting:** a core module of its own (ADR-0002).
- **G19:** electronic signatures. The second-person checks here are permissions, not signatures.
- **G8:** tanks and silos where lots blend.
- **G9 part 2:** a second real quantity on outputs.
- **G14:** holding a whole lot.
- Assay-corrected recipes, consumption posted automatically from output, and kitting.
- Colour formulas and tinting, which are edition code.

## Alternatives considered

| Option                                     | Why not                                                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Recipes as pack data                       | A recipe is a tenant's own, often secret, and changes with approval. A pack is shared by every tenant of the industry |
| A batch module in the paints edition       | Four other industries need the same thing (Context)                                                                   |
| Recipes and orders inside inventory        | Inventory answers what is where. A tenant that only stores goods would carry it, and inventory would hold two jobs    |
| Each industry builds its own order         | Tolerance, scaling, status and trace would be written and tested again each time                                      |
| Judge the tolerance on the issue           | A whole drum would break it on every line, and what was moved is not what went into the batch                         |
| Post consumption from the recipe at output | Nobody would know what was really used, so there would be no trace to a lot and no yield                              |

## Amendment, 29 Dec 2026: an order completes on finished lines, and a reversal opens a finished line again

Status: **Proposed, 29 Dec 2026.** It waits for the owner and the CTO office. It changes D4 and D5. Part A describes what is built already (#2140). Nothing of part B is built, and nothing will be until this is accepted.

**Context.** A person marks a line as finished when nothing more will be dispensed against it. Its lower limit is judged at that moment, and never again. Since #2140 this decides when an order may complete, so two gaps matter:

- **A finished line can end up short with nobody accepting it.** Somebody dispenses 600 of 600 kg and finishes the line. The dispensing is then reversed, for example because the wrong lot was scanned. The line stays finished with nothing dispensed, and the order completes.
- **The right quantity cannot be recorded.** A finished line takes no dispensing and no new limit, and the recipe's item cannot be added as an extra line.

**Decision, part A: what #2140 built.**

- **D4, the row `completed`:** every line of the order must be finished too, extra lines included.
- **D5, dispensing beyond the recipe:** an extra line is only for an item and variant that no line of the recipe has. More of a recipe material, also as an adjustment after a failed test, goes against the recipe's own line with an accepted deviation. A second line for the same item would get around the upper limit. This also replaces the words "as an extra line" in the ADR-0026 amendment of 25 Dec 2026.
- The line for the bulk of a packed item is an exception in both. Packing draws the bulk and nothing is dispensed against that line, so it is finished without judging its limits, and it does not stop an extra line.

**Decision, part B: a reversal opens the line again.**

- **While the order is in progress, reversing a dispensing opens every finished line that it takes from,** in the same transaction. The line takes dispensing, a deviation and a finish again. The order cannot complete until the line is finished once more, and that finish is judged on the new total.
- **It opens the line also when the rest is still within the limits.** One rule is easier to follow than two, and the person confirms the new total by finishing the line again.
- **Accepted limits stay in force.** The person who accepted one still cannot use it (D5).
- **Only a reversed dispensing does this.** Reversing output, an issue to the production place or a return changes no line's total, so it opens nothing.
- **On a completed order the line stays finished.** A completed order takes no new dispensing, and no order goes back a status (D4), so an open line could never be finished. The shortage shows in the variances, and the person who closes the order reviews it.
- **Nothing is lost from the history.** The order's status history has the reversal already, with who, when and why. The audit trail keeps who finished the line before. No posting is changed (rule 7).

**Questions for the owner.**

| #   | Question                                                                            | Default                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q9  | Does a reversal open a finished line again                                          | Yes, while the order is in progress                                                                                                                                        |
| Q10 | A reversal on a completed order that leaves a finished line short                   | Allowed, as today. It shows in the variances before the close                                                                                                              |
| Q11 | A failed test needs more of a material whose line is finished, and nothing is wrong | Not solved here: finish the lines only after the batch passed its test. An action to open a line by hand would need its own permission and reason, and is not proposed now |

**Consequences.** The change is in core/production alone: the reversal command and its tests, the module README, and the text of the "Finish line" dialog, which today says that a finish is final. There is no new table, column, contract or permission, because the marks of a finished line can be empty already. It is one task, built after this is accepted.

**Alternatives considered.**

| Option                                              | Why not                                                                                                                |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Keep today's behaviour                              | An order can complete short with no accepted deviation, and the right quantity cannot be recorded                      |
| Judge every line's limits again at the completion   | It finds the short line but leaves the order stuck, because a finished line takes neither a dispensing nor a new limit |
| Refuse to reverse a dispensing of a finished line   | A wrong lot found late would stay in the genealogy for good                                                            |
| Allow an extra line for a recipe item when finished | The shortage would be spread over two lines with two limits, and neither shows whether the recipe was kept             |
