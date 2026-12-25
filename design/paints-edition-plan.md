# Paints edition: plan

Product owner's plan, 25 Dec 2026, after the owner's go ("start planning the paints edition"). The client order is apparel first, then paints (product scope §2). The apparel warehouse flow (receiving to dispatch) and the warehouse client's Phase 1 are built; apparel's production modules (cutting, sewing) are not. This is the next edition.

**Status: accepted by the owner and the CTO office, 25 Dec 2026.** ADR-0035 to ADR-0039, the ADR-0026 amendment and #143's units were accepted that day (§11). The product choices in §6 are the product owner's recorded defaults.

## 1. Core and templates

The core is the same for every client: no industry and no country in it. Templates sit on top (owner, 25 Dec 2026):

- **An industry template** is the industry's pack (data) plus, only where the industry needs code, its edition module. Apparel's is the apparel pack and the 4-point module; paints' is the paints pack and, in P3, the tinting module. Pharma, aqua processing and the other industries in the product scope get theirs the same way.
- **A country template** is a country pack: languages, the units shown by default, date and number formats, label wording rules. It never carries code.
- **An edition** is the set of templates switched on for a deployment: one industry template and any number of country templates (ADR-0035).
- **Operating models** sit on the same core but are not templates: sub-stores, branches with shops or dark stores, sales channels such as web shops and marketplaces, and outside stores (product scope §3). They are core features and connectors, and they combine with any template. A business that only stores and sells, such as e-commerce fulfilment or a pharmacy chain, runs a pack with no edition module. Their own gaps (G2, G4, G5, G6, G17) are not in this plan.

So paints is a template, and everything this plan adds to core is a gap that pharma, aqua processing, stores and others need too. §7 names, for each core change, which other industries use it.

## 2. Why, and what done looks like

A paint plant runs on batches. It makes a batch by weight from a formula, tests it, adjusts it until it is within its limits, releases it, fills it into cans by volume and ships the oldest stock first. Each step needs a number someone can trust: the weight of each raw material, the batch's measured density, the date it expires.

**Done means:** one batch goes from formula to dispatch in the running app, on a paints deployment, with no paint word in core code:

1. A batch order is made from a formula for a target weight.
2. Raw materials are dispensed by weight against the order, each from a scanned lot.
3. The batch is sampled. Quality scores it with the standard's limits; a failed result leads to an adjustment and a new test.
4. The released batch is filled into cans of each pack size. The batch's measured density gives the weight the fill should have used, and the difference shows as filling loss.
5. Each can carries the batch's lot, manufacture date and expiry date, and the batch label prints.
6. Dispatch picks first expired, first out, and refuses stock with less shelf life left than the setting.
7. The paint-plant acceptance suite (§10) passes.

## 3. Scope

| Phase                   | Contents                                                                                                                                                                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P1: the stock model** | The paints pack; the units it needs; item and variant attributes and item classes; shelf-life rules and FEFO; store classes for flammable goods; the `characteristic_limits` scoring method; the edition switch                                                               |
| **P2: making a batch**  | Core production orders with recipes (dispensing, adjustment and filling are postings against the order); field app dispensing and filling; batch and can labels; the paints demo seed; the paint-plant acceptance suite; conversion by lot for raw materials bought by volume |
| **P3: tinting**         | Colour formulas; a tinting job that turns a base can and colourants into a tinted can, with genealogy                                                                                                                                                                         |
| **Deferred**            | Returnable drums and IBCs with deposits (G7, its own ADR); tanks where lots blend (G8); holding a whole lot and retest holds (G14); several industries on one deployment (G11); safety data sheet management                                                                  |
| **Out of scope**        | Costing and stock value (the client's ERP values stock; this product is MES only); material requirements planning; sales prices; regulatory submissions; any client's name or data                                                                                            |

## 4. Where things stand

| Needed                                                                                 | Today                                                                                                   | Track                                            |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Lots with expiry and retest dates                                                      | Built (ADR-0028 D3)                                                                                     | Reuse                                            |
| Material requests, issue to production, production report                              | Built (`issueAgainstRequest`, `issueToProduction`, `productionReport`)                                  | Reuse                                            |
| A lot on a produced line, and the trace back to what was consumed (ADR-0028 D8)        | Missing: a produced line posts no lot, and no trace is built                                            | #1423 to #1425                                   |
| Quality hold, inspection run, disposition, scoring registry                            | Built (ADR-0026)                                                                                        | Reuse                                            |
| Label printing with pack templates                                                     | Built (ADR-0033)                                                                                        | Reuse                                            |
| Place zones                                                                            | Built (ADR-0034)                                                                                        | Reuse                                            |
| `characteristic_limits` scoring method                                                 | Decided (ADR-0026 decision 5), not built                                                                | Core task, no new ADR                            |
| Writing measured values to a lot                                                       | Half built: inventory has `recordAttributesCommand`; quality does not call it yet (ADR-0026 decision 7) | #1420 to #1422                                   |
| A screen to capture measured values                                                    | Missing: the only capture screen is the 4-point one, in the apparel module                              | #1418, #1419                                     |
| A goods receipt that passes its lot to stock                                           | Missing: the lot code stops at the inspection request                                                   | #1407, #1416                                     |
| Item list, item screen and item import                                                 | Missing: only the demo seed writes items                                                                | Lane I                                           |
| Units for viscosity, density, VOC, gloss, colour difference                            | Missing (G10, #143)                                                                                     | Contract change: owner's yes                     |
| Choosing an edition's packs and modules                                                | The host loads the apparel pack only (`apparelPackRoot`)                                                | Core: ADR-0035                                   |
| Item and variant attributes (shelf life, hazard data, litres per can) and item classes | Items have code, name, base unit and rounding only; ADR-0027's item master has no attributes            | Core: ADR-0036, extends ADR-0027                 |
| Conversion by lot (stock kept in kilograms, entered in litres, by the lot's density)   | Designed (inventory design §6.4), not built (G9)                                                        | Core: ADR-0037                                   |
| Expiry from shelf life, least shelf life at receipt and dispatch, FEFO                 | The allocation policy has the `first_in` order only (G16)                                               | Core: ADR-0038, a new order in ADR-0011's policy |
| Store classes (flammable goods only in flammable stores)                               | Decided (ADR-0011 §5), not built                                                                        | Core task after ADR-0036                         |
| Production orders with recipes                                                         | None, for any industry. The requirements baseline and the platform plan place them in core production   | Core: ADR-0039                                   |
| Formula, dispensing, adjustment, filling                                               | None                                                                                                    | Core production (ADR-0039) plus pack data        |
| Tinting                                                                                | None                                                                                                    | Paints edition module                            |

No screen mockup covers production or paints. New screens follow the base admin pattern (owner, 17 Dec 2026) until mockups exist.

## 5. Approaches

|       | Approach                                                                                                                                                                                                                                  | Trade-off                                                                                                                                                                                                                                    |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A     | Build the paints edition first and work around the gaps inside it                                                                                                                                                                         | Quickest to show, but density conversion, FEFO and production orders would live in paints code. Brewing, food and pharma would each build them again, and the inventory design's exit test (paints with no core change) fails. **Rejected.** |
| B     | Close every core gap, then build the edition                                                                                                                                                                                              | Clean, but nothing paints-shaped can be shown for weeks, and the gaps would be built without a client flow to test them against                                                                                                              |
| **C** | **Two tracks.** Core gaps are built as industry-neutral features, each behind its own ADR. Paints work that needs no approval starts now. Each edition task starts when the core piece under it lands. The target is the thin slice in §2 | Chosen. Progress shows early, core stays neutral, and every gap is tested against a real flow                                                                                                                                                |

**The exit test, read plainly.** The five gaps in §7 are on the core roadmap for several industries whatever paints does: product scope gaps G9 and G16, ADR-0002 and ADR-0024 for editions, and the requirements baseline for production. The inventory design's exit test applies to paints itself: once those land, paints adds pack data and one edition module (tinting), and changes no core table.

## 6. Product decisions (recorded defaults)

The owner's rule is that clients give no requirements and the product owner decides (product scope §1). These follow common practice in paint and coatings plants.

**Sources.** The measured properties follow the standard test methods for paints: density by ISO 2811, Krebs viscosity by ASTM D562 (or a rotational viscometer in mPa·s), fineness of grind by ASTM D1210, colour difference by ASTM D2244, specular gloss by ASTM D523, non-volatile content by ISO 3251 and VOC by ISO 11890. The order flow follows ERP practice for process manufacturing: versioned formulas scaled to the batch size, co-products and by-products, batch characteristics, an expiry date from the shelf life with a minimum remaining shelf life checked at goods receipt, and first-expired-first-out picking.

1. **The process.** Formula → batch order → dispense → make → sample and test → adjust (zero or more times) → release → fill → label → put away → dispatch. Making (premix, grind, let-down) is one step in P2; stages are instructions on the formula, not postings.
2. **Units.** Bulk batches and raw materials are kept in kilograms. Finished goods are counted in cans (pieces): each colour and pack size is its own variant, and the litres in one can are a variant attribute. The batch's measured density (kg/L) links the two at filling.
3. **Items.** Raw materials (resins, pigments, solvents, additives, colourant pastes), packaging (cans, lids, labels), the bulk batch item, and finished goods whose variants are colour (or base) × pack size, with pack sizes 1, 4, 10 and 20 L in the demo data.
4. **Formula.** A formula is a versioned recipe in core production (ADR-0039) whose lines are raw materials in percent by weight, summing to 100, each with a tolerance and a stage. A batch order scales the lines to its target weight and keeps a copy of the recipe version it used.
5. **Dispensing.** Each line is weighed and posted as an issue against the batch order, from a scanned lot. A weight outside the line's tolerance is refused unless someone with the approve permission accepts it with a reason.
6. **Testing.** A sample is taken after let-down. The standard lists viscosity, density, colour difference (ΔE against the colour standard), gloss, fineness of grind, solids and VOC as lot characteristics, scored by `characteristic_limits`. Measured values are written to the lot's attributes (ADR-0026 decision 7).
7. **Adjustment.** After a failed test, extra raw materials are added and posted against the same batch order, with a reason, and a new inspection run starts. The batch keeps every run.
8. **Release.** The existing disposition releases the batch lot from `quality_hold`. A rejected batch stays held; what happens to it (rework or scrap) is a disposition.
9. **Filling.** Filling is an output report on the batch order. It consumes bulk kilograms of the released batch lot and outputs cans of each pack size, which carry the batch's lot. The expected weight is the litres filled times the lot's measured density; the difference from what was consumed is the filling loss and shows as yield. Packaging (cans, lids, labels) is consumed by count. Conversion by lot (ADR-0037) is not needed here; it serves raw materials bought by volume.
10. **Shelf life.** The item states its shelf life in months (24 in the demo for decorative paint). A finished-goods lot's expiry date is its manufacture date plus the shelf life. Raw materials take the supplier's date, or their own shelf life from receipt when the label has none.
11. **Least shelf life left.** Receipt warns below the item's minimum; dispatch refuses stock below the tenant's minimum (6 months in the demo). Both are settings, never code. Expired stock is never allocated or dispatched; a scheduled sweep that moves it to hold is deferred.
12. **FEFO.** The paints allocation policy picks first expired, then first in.
13. **Hazards.** Items carry UN number, hazard class, packing group and GHS pictogram codes as attributes. Flammable goods (an item class) may only be stored in places of a flammable store class. Mixed-storage tables between classes are deferred.
14. **Labels.** A drum label for raw materials at receipt (the existing receipt labels), a batch label for the bulk container, a can label (product, colour, pack size, batch, manufacture and expiry dates, pictogram codes) and a pallet label, as pack templates.
15. **Field app.** Dispensing (scan the order, scan the lot, enter or read the weight) and filling (count cans per pack size) are new. Put-away, lookup and loading are reused.
16. **Demo data.** An invented coatings company with invented products. No client name, no client data, nothing taken from the earlier reference application.
17. **One industry template per deployment.** The templates are chosen when the API starts. A paints deployment runs the paints template (with any country templates) and no other industry, and so does the acceptance suite. A paints demo therefore needs its own deployment, decided with the owner when deployments resume. A list of packs per tenant (G11) stays deferred.
18. **Who owns the batch order.** Core production owns the recipe, the order and its status (draft, released, in progress, completed, closed, cancelled). Dispensing and adjustment are issues against the order; an adjustment is an issue beyond the recipe, with a reason. Filling is an output report. The paints edition adds data, not a batch module; its only module is tinting (P3).

## 7. Core gaps: the five ADRs

Each ADR is industry-neutral: it names no paint word and is tested against at least two other industries in the product scope. The owner and the CTO office accepted all five on 25 Dec 2026.

| ADR                                       | What changes in core                                                                                                                                                                                                                                                                                                                                                                    | Who else uses it                                                                                                                                                                                                                                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0035 Editions by configuration**        | The host reads which templates run when it starts: one industry template (its pack, its edition modules and the scoring methods they register) and any number of country templates (country packs, which carry no code). Replaces the hard-wired `apparelPackRoot`. A list per tenant (G11) stays out                                                                                   | Every industry and country after apparel                                                                                                                                                                                                              |
| **0036 Item attributes and item classes** | Items and variants carry attribute values whose definitions come from the pack (`appliesTo: item` or `variant`), and items carry an item class code. Extends ADR-0027's item master: master-data gains one table and one column                                                                                                                                                         | Pharma (storage conditions, controlled class), aqua processing (species, size grade, catch area), food, chemicals, medical distribution                                                                                                               |
| **0037 Conversion by lot**                | An item may convert between two units by a lot attribute (density, strength in activity units). The movement line keeps the quantity as entered and the factor used; the balance stays in the base unit. Nullable columns only (G9, first part). Not on the thin slice's path                                                                                                           | Pharma (strength in activity units; an assay percentage is not a conversion, as ADR-0037 explains), aqua processing (count per kilogram), brewing, chemicals, fabric mills. Catch weight, the second real quantity, is G9's second part and stays out |
| **0038 Shelf life and FEFO**              | Expiry worked out from the item's shelf life; the least shelf life left accepted at receipt and at dispatch, by setting; the order `first_expired` in ADR-0011's allocation policy; expired stock never allocated or dispatched (G16)                                                                                                                                                   | Pharma (expiry and retest), aqua processing (chilled and frozen shelf life), food, medical distribution, pharmacies, dark stores                                                                                                                      |
| **0039 Production orders**                | A core `production` module: an order for an output item and quantity, made from a versioned recipe (lines by quantity or by percentage of the batch, each with a tolerance), with its own status. Issued against through material requests, with issues beyond the recipe allowed with a reason; reported through `productionReport`, with co-products and by-products as extra outputs | Pharma batch manufacturing, aqua processing (whole fish to fillets, with heads and shells as by-products), apparel cutting and sewing orders, brewing, food                                                                                           |

**#143's contract change, accepted by the owner on 25 Dec 2026 and kept to these units.** Three new dimensions in `unitDimensions`: `mass_per_volume`, `dynamic_viscosity` and `dimensionless`. Six new units with UN/ECE Recommendation 20 codes: kilogram per litre (B35) and gram per litre (GL) for density and VOC; millipascal second (C24) and centipoise (C7) for viscosity; "one" (C62) for colour difference and gloss readings; and micrometre (4H, in `length`) for fineness of grind. Flow-cup viscosity is read in seconds, which already exist. Activity units, pieces per kilogram and weight per metre wait for the industries that need them.

**Core tasks under ADRs already accepted:** `characteristic_limits` (ADR-0026 decision 5) and store classes (ADR-0011 §5, after ADR-0036).

## 8. The paints edition

| Part                                                                                                                                                                                                                                                                                                                                     | Where                                                        | Phase |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----- |
| Paints pack: lot, item and variant attributes, handling-unit types (can, pail, drum, IBC, bag, pallet), stock states, quality standards and defects, label templates and reprint reasons, place zones, allocation policy, translations. Supersedes PACK-T03, and includes stock states now because paints needs its own quarantine state | `packs/industry/paints`                                      | P1    |
| Tinting module: colour formulas and tinting jobs                                                                                                                                                                                                                                                                                         | `products/loomtiq/modules/tinting`, tagged `industry:paints` | P3    |
| Paints demo seed and the paint-plant acceptance suite                                                                                                                                                                                                                                                                                    | `products/loomtiq/apps/api` (seed), acceptance spec          | P2    |

The pack can be written and checked now (`tools/packs`), but the host loads it only after ADR-0035. Attributes whose units are missing wait for #143, and item and variant attributes wait for ADR-0036. There is no paints batch module: formulas, dispensing, adjustment and filling are core production plus pack data (§6, decision 18).

## 9. Lanes and order

| Lane                        | Work                                                                                                                                                                                              | Starts                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Q. Quality**              | `characteristic_limits` method, its standard parameters and tests against a paint batch, a trim and a chemical; then the check of a standard's limits (#1415) and the core capture screen (#1418) | Method on main (batch 65); the rest ready |
| **K. Pack**                 | Paints pack, part 1: handling-unit types, stock states, defects, reprint reasons, zones, translations, attributes whose units exist                                                               | On main (batch 65)                        |
| **D. ADR texts**            | The full texts of ADR-0035 to 0039                                                                                                                                                                | Accepted 25 Dec 2026                      |
| **E. Editions**             | ADR-0035 tasks                                                                                                                                                                                    | Ready                                     |
| **I. Items**                | ADR-0036 tasks, with the item list, item screen and item import that do not exist yet; then store classes                                                                                         | Ready                                     |
| **U. Units and conversion** | #143, then pack part 2 (the remaining attributes); ADR-0037 tasks after the thin slice                                                                                                            | #143 ready; the rest in that order        |
| **S. Shelf life**           | ADR-0038 tasks                                                                                                                                                                                    | Ready                                     |
| **P. Production**           | What ADR-0039 says must exist first (#1420 to #1425 and its other rows), then the ADR-0039 tasks, field app dispensing and filling, labels, seed and suite                                        | Ready                                     |
| **T. Tinting**              | Tinting module                                                                                                                                                                                    | After P2                                  |

Each lane's tasks are issues in the ready-task shape of `design/ai-coding-tools.md` §3. The issues of lanes E, I, U, S and P are written against the ADRs as accepted. #1385 lists them as they are opened.

## 10. Acceptance: the paint-plant suite

A golden dataset loaded through the seed, run end to end, as the inventory design §11 asks:

- **PP1** A formula scales to a 1,000 kg batch order, and every line's quantity is exact.
- **PP2** Dispensing outside a line's tolerance is refused, and accepted with an approver and a reason.
- **PP3** A failed test, one adjustment and a passing retest release the batch; both runs stay.
- **PP4** Filling 800 L of cans in several pack sizes from a batch with a measured density of 1.25 kg/L expects 1,000 kg; consuming 1,004 kg records a 4 kg filling loss.
- **PP5** Each can's lot has the batch's manufacture date and an expiry 24 months later.
- **PP6** Dispatch picks the can that expires first and refuses one with less than 6 months left.
- **PP7** A flammable item can't be put away outside a flammable store.
- **PP8** Genealogy goes from a can back to the batch and to every raw-material lot dispensed into it.
- **PP9** The two-tenant isolation suite covers every new table.
- **PP10** `core/` contains no paint word (a lint or grep check).

## 11. For the owner

The owner said yes to each on 25 Dec 2026:

1. ADR-0035, editions by configuration.
2. ADR-0036, item attributes and item classes.
3. ADR-0037, conversion by lot.
4. ADR-0038, shelf life and FEFO.
5. ADR-0039, production orders in core.
6. #143's new unit dimensions, kept to the paints units.
7. The ADR-0026 amendment that ADR-0039 needs: a failed lot of production output stays held for an adjustment.

Everything else here is the product owner's recorded default and can be changed by saying so.

## 12. Not checked, and risks

- No paint client has described its plant. The process in §6 is common practice, not a client's.
- Five ADRs is the largest core change since inventory M2. Lane order keeps them independent so a no on one stops only its own lane.
- A paints demo needs a second deployment on the droplet, which is already close to its memory limit (8 GB).
- Production orders in core will also be used by apparel later; their design must be checked against cutting and sewing before it is accepted, not only against paints.
