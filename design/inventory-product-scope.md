# Inventory product scope: industries, operating models and what the core must support

| | |
| --- | --- |
| Status | **Draft by the product owner** (Claude Code), 3 Dec 2026, for the CTO office. Written on the owner's direction of 3 Dec 2026, and widened the same day to the industries the owner added |
| Use | The test every inventory decision must pass. It widens [inventory design §4.1](inventory-design.md#41-what-each-industry-forces-the-model-to-support). It changes no accepted decision by itself: each gap in §5 becomes an ADR or a task |
| First applied to | [ADR-0028](decisions/0028-inventory-tracking-m2.md) |

## 1. How requirements are set

loomtiq is a product. It is sold to many companies in many industries, and **no client supplies its requirements**. The first client is in apparel and the next is in paints: they set the order in which editions are built, not what the product must do. The owner's direction of 3 Dec 2026 sets the bar: the product must serve every industry in §2, and others like them, **with minimum changes**.

The product owner sets the requirements from three sources:

- how each industry works on the floor;
- public standards and rules: GS1 for identifiers, barcodes and trace events; ISA-95 for floor systems; UN/ECE for units; the rules on medicines and food where they shape stock;
- how established warehouse and ERP products solve the same problem.

Six rules follow.

1. **Every decision is tested against every industry in §2 and every operating model in §3,** not only the first edition.
2. **Where industries differ, the difference is data** (a pack or a setting), never a value fixed in code ([ADR-0003](decisions/0003-editions-and-packs-on-main.md), [ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)).
3. **The system never forces a physical action.** If the floor can do it in one step (carry a carton off a pallet, move a full pallet), the system records it in one step. A size limit applies when a container is filled, never when it moves.
4. **Outside systems are equal to screens.** Anything a screen can do, a connector can do with the same command, and every stock change is published as an event.
5. **Each requirement names its source** (§7), and says how strong the source is.
6. **A new industry costs a pack, sometimes an edition module, and its connectors. It never costs a change to a core table** (§2.1).

## 2. Industries

| Industry | What makes its stock different | Containers |
| --- | --- | --- |
| **Apparel** (first edition, for the first client) | Style × colour × size. A dye lot spans many fabric rolls, and each roll has its own measured width, length and shade. Cut bundles carry the roll's identity to the garment. Fabric is often bought for one order. Work goes out to subcontractors and comes back | Roll, cone, bale, bundle, carton (one size or an assortment), pallet |
| **Paints and coatings** (second edition, for the next client) | Batches with measured density, viscosity and colour difference. Shelf life and retest dates. Made by weight and sold by volume: the batch's density converts one to the other. Tinting turns a base into a colour. Hazard classes limit what may be stored together | Can, pail, drum, IBC (often returned), pallet |
| **Brewing and beverages** | Bulk liquid in tanks, where lots blend. A brew takes days: materials are consumed long before the output exists, and one tank fills kegs, bottles and cans. Kegs, casks and crates come back and carry a deposit. Best-before dates. Spent grain and yeast are by-products. Stock may be duty-suspended until it leaves a bonded site | Tank (a place, not a container), keg, cask, crate, case, pallet |
| **Distribution and e-commerce fulfilment** | Very many items, few attributes. Goods arrive on labelled pallets announced in advance, and are stored as pallets, cases and single pieces. Cartons and totes mix many items. Stock is promised to several sales channels at once. Returns come back and are graded. One warehouse may hold stock for several owners | Pallet, case, inner pack, tote, roll cage |
| **Fabric mills** (spinning, weaving, knitting, dyeing and finishing) | Every roll, beam and bale has its own length and its own weight, and both are real: neither is worked out from the other. A dye lot spans many rolls. Fabric shrinks or stretches in finishing, so the output is measured, not calculated. Rolls are graded by inspection points. Mills also dye and finish other companies' fabric. Dyes and chemicals have batches and shelf lives | Bale, cone, warp beam (returned empty), roll, pallet |
| **Pharmaceutical manufacturing** | Every delivery of a material gets its own code and waits in quarantine until quality releases or rejects it. A passed retest date sends a lot back to quarantine. The strength measured for a batch changes how much of it a recipe needs. Rejected and controlled stock is kept apart. Release and rejection are signed by a named person. Finished packs carry a serial number each | Drum, bag and other containers (each one labelled and sampled), carton, pallet |
| **Poultry layer farms** | A flock is placed in a house and lays for more than a year. Birds die or are culled every day. Eggs are collected daily, graded by weight, and packed in trays and cases; their life runs from the day they were laid. Feed is bulk in silos, where deliveries blend. Vaccines are batches kept cold | Tray, case, crate, pallet; silo (a place, not a container) |
| **Seafood and food processing** (shrimp) | Raw material arrives by weight, in crates with ice, from a named farm and harvest. It is graded by count per weight, and one lot becomes many products with a measured yield; heads and shells are by-products. A carton is counted and weighed, and both matter. Frozen stock is kept in temperature zones. Each processing step makes a new lot that traces back to the harvest. Stock is held until a laboratory result arrives, and is often packed for one buyer's order | Crate or tub (weighed empty), pouch, master carton, pallet |
| **Medical distribution** | Thousands of items, each pack with a batch and an expiry date. The same manufacturer's batch arrives from several suppliers and must be one lot. A delivery with too little life left can't go into saleable stock, and customers set the least life they accept. A recall holds a batch everywhere at once and lists who received it. Cold items and controlled substances are stored apart. Sold by case, box or strip. Some markets require each pack's serial number to be checked or reported as it passes | Case, box, tote, pallet |
| **Retail pharmacies** | Many small shops. Sold at a counter, often as part of a pack: a strip from a box. The sale has happened whatever the books say. Expired stock goes back to the supplier. Controlled items need a register of every movement. Shops are refilled from a central store to a minimum and a maximum | Box, tote |
| **Quick-commerce dark stores** | Hundreds of small stores, each with a few thousand items in bins, refilled from a hub several times a day. An order is picked within minutes, so the ordering app must know what each store has now. Fresh food lasts days: first expired goes first, and what is near its date comes off sale. Produce is sold by the piece and weighed. Waste is booked daily, and bins are counted all day | Tote, crate, roll cage |
| Discrete and electronics | As in the design §4.1. Not on the roadmap, and not ruled out | — |

**Build order follows the clients.** Apparel and paints have clients, so their editions and packs are built first, in that order. No other industry has a pack or an edition planned. Every decision is still tested against all of them (rule 1), and each gets its pack when it is scheduled. Distribution is an operating model (§3), not an edition.

### 2.1 What a new industry may cost

"Minimum changes" is defined here, so that it can be checked.

| A new industry adds | What it is | Examples |
| --- | --- | --- |
| **A pack**, always | Data: attribute definitions, handling-unit types and what holds what, reason codes, the words for statuses and dates, the units it uses, label and number formats, translations | Count per weight and glaze for shrimp; tray and case for eggs; "quarantine" and "released" for medicines |
| **An edition module**, only for a process the core lacks | Code in `products/loomtiq/modules/`, tagged with its industry. It posts stock through the core's commands and owns no stock table | Flock records; tinting; dispensing against a prescription; cutting |
| **Connectors**, as needed | Adapters on the connector core ([ADR-0012](decisions/0012-integration-framework.md)) | A point of sale; a medicine-verification system; a grading machine; an ordering app |

A new industry **never** needs:

- a change to a core table, or a new dimension on the stock key;
- a core movement type of its own;
- its name, or a client's, in core or platform code (rule 8 in `AGENTS.md`).

When an industry needs something the core can't do, the answer is a **neutral capability**: described without naming the industry, useful to more than one, and switched on by data. Every gap in §5 is written that way. A need that can't be put that way belongs in the edition module.

### 2.2 The questions every industry is tested with

An industry is described by its answers to these questions. Each answer must be a setting or pack data. Where it can't be yet, the gap is named.

| # | Question | Answered by | Open gaps |
| --- | --- | --- | --- |
| 1 | What identifies stock: a variant, a lot, a serial number, or only an expiry date? | Tracking policy (ADR-0028 D3, D9) | G13, G22 |
| 2 | How is it counted: one unit, pack tiers, two real quantities, a conversion that differs by lot? | Design §6.4 | G9, G10, G17 |
| 3 | How long does it last, and what happens near the end and at it? | Lot dates (ADR-0028 D3) | G16 |
| 4 | Who decides it may be used, and can they decide for a whole lot at once? | Status and status reason; approvals (ADR-0011 §6) | G14, G19 |
| 5 | What holds it, and does the container come back? | Handling-unit types (ADR-0028 D4–D7) | G7 |
| 6 | Where may it be stored, and what may share a place? | Store classes (ADR-0011 §5) | G8, G21 |
| 7 | Whose is it? | Owner dimension (design §6.10) | — |
| 8 | How is it made or changed: recipe, yield, grading, repacking? | Production report with several outputs (design §6.5) | G3 |
| 9 | How far must it trace, and who must be told? | Genealogy (ADR-0028 D8); events (design §7) | G14, G20 |
| 10 | How does it flow: a few large movements or very many small ones; how many sites; which outside systems? | Operating models (§3) | G2, G4, G5, G6, G15, G18 |
| 11 | What must be proven to a regulator? | Audit trail (`platform/write`); the append-only ledger | G19 |

### 2.3 What each industry costs

Every industry needs a pack. The table shows the rest.

| Industry | Edition module | Connectors | Core gaps to close first |
| --- | --- | --- | --- |
| Apparel | Cutting and bundles; assorted cartons | Buyers' systems; ERP | None beyond M2 (with G22), M3 and G17 |
| Paints | Tinting | — | G9, G8, G16 |
| Brewing | Brew and tank schedule; duty | — | G7, G8, G9, G3 |
| Distribution | None: it is an operating model | Sales channels; carriers; ERP | G2, G4, G6 |
| Fabric mills | None for stock | Looms and inspection machines, if wanted | G9 (length and weight), G7 (beams) |
| Pharmaceutical manufacturing | Dispensing by weight | A serial-number repository; a laboratory system | G14, G19, G9 (strength), G21, G13 |
| Poultry layer farms | Flock records: placement, daily deaths, feed, eggs collected | Grading machines, if wanted | G8 (silos), G16, G3 |
| Seafood processing | Receiving by weight, with tare and ice taken off | Scales and label printers; traceability reports; outside cold stores | G9 (count and weight), G16, G14, G20 |
| Medical distribution | None | Medicine-verification systems; ERP | G16, G14, G13, G4 |
| Retail pharmacies | Dispensing against a prescription | Point of sale | G18, G5, G4, G16 |
| Quick-commerce dark stores | None | The ordering app; dispatch | G6, G18, G4, G5, G7, G16, G15 |

Gap G17 (pack tiers) stands in front of every row, the first client's included, so it is the first task after M2.

No row needs a core table changed for it alone. Each gap serves several rows, and each is an addition: new columns, new tables or new pack data, never an edit to a merged migration.

### 2.4 Needs that the core already covers

Each was checked against the model. None needs a change.

| Need | How it is recorded |
| --- | --- |
| Stock known only by its expiry date (a store that ignores suppliers' batch codes) | A lot whose code is made from the date |
| A flock of birds | A lot of the item, in a house that is a location. Its age is read from the lot's date and never stored |
| Birds that die or are culled; a sample taken for testing; food thrown away; weight lost in storage | Scrap, issue or adjustment, with a reason code from the pack |
| Eggs collected; a lot graded into sizes; a block repacked under a buyer's brand; water glaze added | A production report: what went in and what came out, with by-products |
| A product made without using up its source (eggs from a flock) | The report names the flock's daily record as its source document, and the trace follows it (ADR-0028 D8, third level) |
| Certified stock (a farm standard, organic) | A lot attribute, and an allocation rule that asks for it (ADR-0011 §3) |
| Quarantined, released, rejected, recalled, returned | The four stock statuses with a status reason. The pack supplies the words |
| A container weighed empty | A measured attribute on the handling unit |
| An own code for each delivery, beside the supplier's batch number | The lot's code, and the origin's code as a field (ADR-0028 D3) |
| A regulator's report (a traceability lot list, a controlled-substance register) | A report or a connector over the ledger, the lots and the events |
| Patient or prescription details | Never in inventory. They stay in the edition module, and events carry no personal data |

## 3. Operating models

One company may use several at once.

| | Model | What it means | What the core needs |
| --- | --- | --- | --- |
| A | **Inbuilt sub-stores** | One site: a main store and smaller stores inside loomtiq (a floor store, a line-side store, a department store) | Stores as warehouse-level locations with a store class (design §6.8). A store keeper works only in their own stores. Request → approve → issue → acknowledge → return. Minimum and maximum levels per store. Counts per store |
| B | **Central warehouse with own branches** | Stores at other sites, also in loomtiq: from a few branches to hundreds of shops or dark stores | A two-step transfer: stock is in transit until the other side confirms, and differences are recorded |
| C1 | **Central warehouse with sales channels** | Web shops, marketplaces, an ordering app or a point of sale sell the stock | Availability out, per channel, with a buffer. Orders in, as reservations. Pick, pack and ship confirmations out. Returns in. A sale or a pick is recorded even when the books show too little (gap G18) |
| C2 | **Central warehouse with production floor systems** | A floor system runs production and reports to the warehouse | Material requests in. Consumption, output, scrap and returns in, with lots and containers. Consumption and output arrive as separate messages. Genealogy by production order |
| C3 | **Central warehouse with outside sub-stores** | A store, a logistics provider or a plant that runs its own system | A choice per connection: the stock stays in our ledger and changes only by their confirmed messages, or it leaves our books at dispatch. Either way, a regular check against their stock report |
| D | **Under a company's ERP** | The ERP keeps the books and loomtiq runs the stock ([ADR-0012](decisions/0012-integration-framework.md)) | As decided there |

Models C and D share three building blocks: idempotent commands ([ADR-0008](decisions/0008-idempotent-commands.md)), an event for every stock change (design §7), and the connector core (ADR-0012). A sales-channel or floor-system connector is one more adapter on that core, not a new mechanism.

## 4. What the core must support, and where it stands

| Capability | Who needs it most | Decided in | State on 3 Dec 2026 |
| --- | --- | --- | --- |
| Double-entry ledger, exact quantities, statuses, owners | All | Design §6.3–§6.10 | Built (M1) |
| Stock held for other owners: a logistics provider's depositors, consignment, customer-supplied material | Distribution, apparel, fabric mills, seafood | Design §6.10 | Model built; flows in M3 |
| An event for every stock change | C1, C2, C3, D | Design §7 | **Not built. Decided: build now** (§6) |
| An event when a lot or a handling unit is created or nested | C2, C3; traceability reports | Design §7 lists a new lot only | Gap G20 |
| Lots with typed, measured attributes and their history | All | ADR-0028 D1–D3 | M2 |
| Expiry, best-before and retest dates | All but apparel and discrete | ADR-0028 D3, D11 | M2 |
| Shelf-life rules: an expiry date from the shelf life, the least life left at receipt and at dispatch, what happens at expiry | Medical distribution, pharmacies, dark stores, food, paints | Design §6.1, in part | Gap G16 |
| Holding a whole lot at once; a passed retest date | Pharma, medical distribution, food | Design §6.5 (lot status) | Gap G14 |
| Containers inside containers; a labelled pallet received in one posting | Distribution, all | ADR-0028 D4–D7 | M2 |
| Moving a full container is never refused for its size | Distribution | ADR-0028 D6 | M2, up to 500 stock lines in one pallet; more needs gap G2 |
| Genealogy: exact (roll → bundle), by report (a blend), by production order | Apparel; paints, brewing and food; C2 | ADR-0028 D8 | M2 for the first two; the third is gap G3 |
| Serial numbers, kept in stock or only recorded as goods pass | Discrete; pharma, medical distribution, pharmacies | ADR-0028 D10 | Not in M2. A mode, designed when an edition needs it: gap G13 |
| GS1 barcodes: any well-formed label is read | Distribution, paints, brewing, food, medicines | ADR-0028 D11 | M2 |
| Pack tiers per item, and a barcode for each tier | All | Design §6.4 | Designed, not wired: gap G17 |
| Conversion by lot (density, strength) and two real quantities (count and weight, length and weight) | Paints, brewing, pharma; seafood, fabric mills, dark stores | Design §6.4 | Designed, not built: gap G9 |
| Reservations, availability, allocation by configured policy (FIFO, FEFO, same shade, same batch) | All; C1 | Design §6.12, ADR-0011 | M3 |
| Availability per sales channel, with a buffer that is a publishing rule and never a stock adjustment | C1 | New | Gap G6 |
| A sale, a pick or reported consumption is recorded even when the books show too little | Pharmacies, dark stores; C1, C2 | Design §6.1 (negative-stock rule) | Not built: gap G18 |
| Two-step transfers with stock in transit, to a branch or an outside store | B, C3 | ADR-A, not yet written | Gap G4 |
| Sub-store working: permissions by store, requests, minimum and maximum | A; pharmacies and dark stores at scale | New | Gap G5 |
| Returnable containers with deposits: kegs, IBCs, crates, pallets, totes, beams, trays | Brewing, paints, distribution, fabric mills, layer farms, dark stores | New | Gap G7 |
| Tanks and silos: a place where lots blend | Brewing, paints, layer farms | New | Gap G8 |
| Storage rules by store class: hazard separation, duty-suspended stock, temperature zones, secure stores | Paints, brewing, medicines, food, dark stores | ADR-0011 §5 | M3. Areas by status is gap G21 |
| A second person's approval, and a signature, on chosen commands | Pharma, medical distribution; any company for large adjustments | ADR-0011 §6 | Approvals decided, not designed. The signature is gap G19 |
| One deployment serving tenants of different industries | All | ADR-0024 leaves it out | Gap G11 |
| Valuation | All | Design §6.15 | M4 |

## 5. Gaps this scope opens, and where each lands

G1 to G15 came from the first four industries. G16 to G22 came from the seven added later on 3 Dec; the same pass widened G7 to G15.

| # | Gap | Why it matters | Where it lands |
| --- | --- | --- | --- |
| G1 | Outbox events were deferred | Every connector model needs them | The M1 close-out, now: INV-T29, INV-T31, INV-T32 |
| G2 | A posting runs several queries for each line (`application/move-stock.ts`). The 500-line target of design §4.2 has not been measured, and a pallet holding more than 500 stock lines can't move in one movement | Mixed pallets in distribution | A set-based posting path for movements whose lines the server derives, before distribution-scale scenarios. Until then ADR-0028 D6 stops a pallet at 500 stock lines **when it is filled** |
| G3 | Genealogy by production order | Floor systems, brewing and paints report consumption and output apart. Eggs come from a flock that is not used up | With the first floor-system connector. ADR-0028 D8 keeps it open: it needs no table change |
| G4 | Transfers to a branch and to an outside store, with stock in transit | Models B and C3, up to hundreds of shops | ADR-A, widened to cover both. M3 |
| G5 | Permissions by store, requests between stores, minimum and maximum per store | Model A. Permission by store also keeps controlled items to the people of a secure store | M3, as one epic: sub-store working |
| G6 | Availability per sales channel | Model C1 | M3, after reservations; then the first sales-channel adapter |
| G7 | Returnable containers. A keg is a container, an asset with its own number, and something a customer owes back. A warp beam, an egg tray, a crate and a tote are the same thing | Brewing, paints, distribution, fabric mills, layer farms, dark stores | Its own ADR after M3. ADR-0028 D4 keeps it open: an empty unit keeps its code and is filled again |
| G8 | Tanks, silos and other places where lots blend | Brewing, paints, layer farms | M3, as a put-away rule on the location: adding a second lot needs a blend posting |
| G9 | Conversion by lot, and a second real quantity | Paints sell litres and stock kilograms. A stronger batch of an active ingredient needs less. A carton of shrimp is counted and weighed; a roll has a length and a weight | After M2 and ahead of M5, following G17: conversion by lot first, then the second quantity. Both are additions: nullable columns on the movement line and the balance, and an optional field on the events |
| G10 | The unit table is code in `platform/quantity`, and it is short. It lacks units for measured attributes (inch, yard, gram per square metre, kilogram per litre, millipascal second, "one") and most package units (carton, drum, roll, vial) | A pack attribute can't name its unit, and each new industry would need a platform change for its units | A `platform/quantity` task before PACK-T02: carry the UN/ECE lists trade uses (Recommendation 20 units, and Recommendation 21 package codes, which have no fixed factor), so a pack only chooses from them |
| G11 | Packs load for the whole deployment (ADR-0024 version 0) | Two industries can't share one deployment. One tenant may also need several packs at once: a mill with a garment unit, a layer farm with a feed mill | The per-tenant pack mechanism, before M5 |
| G12 | Required attributes are per edition, not per item class | One warehouse holds fabric and trims, paint and beer, or medicines and groceries | M3, when master data gives inventory the item class |
| G13 | Two ways to track a serial number: each unit as its own stock line, or a number recorded only as goods are received or shipped | A pallet of serialised medicine packs holds thousands. One stock line each would turn every pallet move into thousands of lines. Established products offer both ways and fix the choice once the item has transactions | Its own ADR when an edition needs serials. ADR-0028 D10 keeps the choice open: M2 has no serial flag and no serial field |
| G14 | Holding a whole lot at once (a recall), and sending a lot back to hold when its retest date passes | Brewing, paints, food. **Required** in pharma and medical distribution | M3, with holds. ADR-0028 D3 leaves lot status out of M2 only |
| G15 | The design volumes are assumptions "to confirm with pilot data" (design §4.2, §16). The first client's data can confirm them for apparel only | The targets may be wrong for a distribution centre, and for very many small movements across hundreds of sites (shops, dark stores) | A measured run on reference hardware with both load shapes, before M3 ends |
| G16 | Shelf-life rules: an expiry date worked out from the item's shelf life when the label has none; the least life left that is accepted at receipt and promised at dispatch; what happens at expiry | Medical distribution, pharmacies, dark stores, food, paints. Established products make a short-dated receipt a warning or an error by setting | M3, with allocation (first expired, first out) and holds. The policy fields are additions |
| G17 | Pack tiers per item are designed and coded (`convertByFactor`) but not wired: `baseQuantityOf` passes no item conversions. A barcode on a case names the item **and** the tier, and the item copy holds one GTIN per variant | Every industry: a carton of 12, a box of 10 strips, a tray of 30. Receiving by case scan is the normal way in distribution | The first task after M2, with master data: the item's pack tiers and a GTIN for each. Additions only |
| G18 | A physical fact the books can't cover: a sale at a counter, a pick, or consumption reported by a floor system, for stock the books don't show. The design has a negative-stock rule per location type (§6.1). It isn't built, and M1 refuses | Pharmacies, dark stores, C1, C2. The sale has happened whatever the books say (rule 3) | An ADR with the first point-of-sale or floor-system connector: the rule as data, per location type and movement type, and a work list of every balance below zero. Until then, refused |
| G19 | A signature on chosen commands: the signer is one named person, signs in again, and the meaning (approved, released, destroyed) is kept with the audit row | Pharma and medical distribution, under the rules on electronic records. ADR-0011 already makes second-person approval a core capability, and says the audit trail must be able to carry signatures | In the approvals design (ADR-0011 §6), before the first regulated edition |
| G20 | No event says that a lot or a handling unit was created, nested or taken out. Nesting is not a movement (ADR-0028 D6), so `stock_moved` can't show it | A traceability report in a standard's terms (EPCIS has an event for packing units into units). An outside store that must know what is on a pallet | With M2's first event task, after INV-T32. Design §7 already lists `lot_created` |
| G21 | A store class says which item classes and movement types it allows, not which statuses | A cage for rejected stock, a quarantine area. In pharma the status decides where stock may be stored | M3, with store classes (ADR-0011 §5): one more list on the store class |
| G22 | No rule says which lot code a receipt sends: the code on the label, or a code of our own for each delivery | A dye house that numbers each order's lots from 1 would have a later delivery join an earlier lot unnoticed, and shades would mix. A medicine maker must code each delivery. Inventory can't tell the two cases apart (ADR-0028 D3) | Pack data read by the receiving flow, in the task that first passes lots from purchasing to inventory (M2). It matters for the first client |

## 6. Decisions taken by the product owner, 3 Dec 2026

These questions were waiting on the owner as if a client would answer them. They are product decisions, and are now decided.

| Question | Decision | Why |
| --- | --- | --- |
| M1-Q4: outbox events in M1? | **Build them now** (INV-T29, INV-T31, INV-T32), with the planner's defaults for CO-Q1, CO-Q2, CO-Q3 and CO-Q6 | Every model in §3 except A needs them, and M1's exit in the design already names them |
| M2-Q1: ADR-0028 | Decided as revised on 3 Dec. Waits for the CTO office to accept | — |
| M2-Q2: a minimal paints pack now? | **Yes,** and a distribution scenario joins the M2 acceptance suite. No brewing pack until brewing is scheduled | The next client is in paints, so the paints pack is the proof of goal G3 that matters. A brewing pack now would spend the first client's time on an industry with no client |
| M2-Q3: pack contents and units | The planned lists stand. The missing units are gap G10 | The codes are UN/ECE Recommendation 20 codes, checked in the task |
| M2-Q4: does M2's exit need the floor app? | **No.** M2 exits on the API-level scenarios; the floor flows follow the floor lane | Rule 4: a scanner and a connector use the same commands |
| M2-Q6: serials in M2? | **Not in M2 at all:** no table, no policy flag and no contract field (ADR-0028 D9 and D10, as revised). Serials are designed as a mode when an edition needs them (gap G13) | Apparel and paints don't use them. Two ways of tracking exist, and the choice can't change once an item has stock, so a yes-or-no flag frozen now would be wrong |
| M2-Q7: who numbers handling units? | In M2 the caller sends the code: an SSCC or the company's own label. Server numbering and leased ranges come with the floor lane | Distribution and floor systems arrive with their labels already printed |
| M2-Q8: paint quantities in the base unit in M2? | **Yes,** and gaps G17 and G9 follow M2 at once | — |
| M2-Q9: required attributes per edition or per item class? | Per edition in M2; per item class is gap G12 | — |
| M2-Q10, M2-Q12, M2-Q13 | As recommended: the location's path; host integration specs; later | Technical |
| M4-Q1: valuation at the first go-live? | M4's exit is "inventory value reconciles to its own valuation entries". Posting to a general ledger goes through a connector (model D) or a later finance epic | A product sold under many ERPs can't make one general ledger its exit test |
| Design §16: the second industry | Paints stays second (M5). Brewing follows when it is scheduled. Distribution is not an edition: it is an operating model, proven by a scenario in every milestone from M2 on | The next client is in paints |

Decided when the owner added seven industries, later on 3 Dec:

| Question | Decision | Why |
| --- | --- | --- |
| Which industries must the design pass? | The eleven named in §2. A new one joins by answering the questions in §2.2 | The owner's direction: any industry, with minimum changes |
| Do the new industries get packs or editions now? | **No.** Build order follows the clients: apparel, then paints | A pack with no client behind it spends the first clients' time |
| What identifies a lot? | The item and the code. Who made or numbered it (the origin party) is a field, not part of the identity (ADR-0028 D3, as revised) | One manufacturer's batch bought from three suppliers must be one lot, or a recall sees only part of it. Established ERPs identify a batch the same way, so a connector maps one to one |
| Is a point of sale part of inventory? | **No.** It is a connector (model C1). Inventory records the sale | Rule 4 |
| Where do flock records, prescriptions and tinting live? | In edition modules, which post through the core's commands | §2.1 |
| How does a new industry get its units? | From the unit table, which carries the standard lists (gap G10). A pack never invents a unit code | A connector must be able to send any quantity with a standard code |
| What proves the system to a regulator's inspector? | Not a core feature. A kit of evidence for each release, built from the acceptance suites, when the first regulated edition is scheduled | The tests are already named after their acceptance cases |

**Still for the CTO office:** accepting ADR-0028; approving the two event contracts in INV-T29; ADR-A when it is written.

## 7. Sources

Found by web search on 3 Dec 2026, in three rounds. The findings come from the search summaries of these pages, not from a full reading of each one; a page is read in full when its gap is planned. "Strength" says how far to trust each source.

| Source | Used for | Strength |
| --- | --- | --- |
| GS1 General Specifications and change notices ([index](https://ref.gs1.org/standards/genspecs), [FNC1 rule](https://www.gs1.org/docs/barcodes/GSCN_16_477_FNC1.pdf), [returnable assets](https://www.gs1.org/docs/barcodes/GSCN_21-118_GRAI.pdf), [dates on healthcare products](https://www.gs1.org/docs/barcodes/GSCN_21-040_HealthcareExpDate.pdf), [variable measure](https://www.gs1.org/1/gtinrules/en/rule/138/trade-item-sold-in-variable-measure-varies-in-total-weight)) | Identifiers with a fixed length need no separator; every other identifier runs to the separator. The returnable-asset identifier (8003), whose own example is a beer keg. A day of `00` in a date means the last day of the month, and regulated healthcare labels may no longer use it. A variable-measure item's label carries its weight | Standard |
| GS1 [EPCIS](https://ref.gs1.org/standards/epcis) | Trace events say what, when, where and why. Their kinds: object, aggregation (units packed into units), transformation, transaction | Standard; the text itself was not read |
| UN/ECE Recommendation 20, as published in the [Peppol code list](https://docs.peppol.eu/poacc/billing/3.0/2024-Q2/codelist/UNECERec20) | Unit codes confirmed: `INH` inch, `B35` kilogram per litre, `C24` millipascal second, `C62` one. Still to confirm in the task: yard, gram per square metre | Standard |
| Rules on making medicines: [US good manufacturing practice](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-C/part-211) (§211.80), [EU good manufacturing practice, chapter 5](https://www.gmp-compliance.org/files/guidemgr/2014-08_gmp_chap5.pdf) | A distinctive code for each lot in each shipment received. Each lot is marked quarantined, approved or rejected | Regulation, from search summaries and partly from older editions |
| Rules on electronic records: [US part 11](https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-11) and its [guidance](https://www.fda.gov/regulatory-information/search-fda-guidance-documents/part-11-electronic-records-electronic-signatures-scope-and-application) | An audit trail that never hides earlier entries. A signature that belongs to one person | Regulation. The EU's Annex 11 was not found in its own text |
| Rules on distributing medicines: [EU good distribution practice](https://www.ema.europa.eu/en/good-distribution-practice), [EU safety features](https://eur-lex.europa.eu/eli/reg_del/2016/161/oj/eng), [US serialisation guidance](https://fda.gov/media/168276/download), [a wholesalers' guide to EPCIS](https://www.hda.org/getmedia/b3c2bd0d-30a8-4ca0-a60c-12d58d91ec3c/2020-09-29-Getting-Ready-for-EPCIS.pdf) | Returns, recalls and falsified products are recorded. A pack's serial number is checked and retired when it is supplied to the public, and by a wholesaler on export. Serial data is exchanged as EPCIS events | Regulation and trade guidance, from search summaries. Checks by wholesalers inside a market were not confirmed |
| Food traceability: [the US rule](https://www.fda.gov/food/food-safety-modernization-act-fsma/fsma-final-rule-requirements-additional-traceability-records-certain-foods), [its text](https://www.federalregister.gov/documents/2022/11/21/2022-24417/requirements-for-additional-traceability-records-for-certain-foods), [the later date](https://www.federalregister.gov/documents/2025/08/07/2025-14967/requirements-for-additional-traceability-records-for-certain-foods-compliance-date-extension) | Records at harvest, first receipt on land, packing, shipping, receiving and transformation. A new lot code at transformation and never at shipping, kept with the place that gave it. Compliance moved from January 2026 to July 2028 | Regulation. The final notice of the new date was not read |
| An ERP vendor's help: [batch where-used list](https://help.sap.com/saphelp_erp60_sp/helpdata/en/64/feb753128eb44ce10000000a174cb4/content.htm) | Input and output batches are linked through the production order, and one order's inputs can't be told apart | Vendor documentation |
| ERP vendors' help: [where a batch number is unique](https://help.sap.com/saphelp_erp60_sp/helpdata/en/b6/fdb753128eb44ce10000000a174cb4/content.htm), [serial numbers recorded only at sale](https://learn.microsoft.com/en-us/dynamics365/supply-chain/sales-marketing/register-serial-numbers-sales-process), [strength of a batch](https://learn.microsoft.com/en-us/previous-versions/dynamicsax-2012/appuser-itpro/about-potency-management), [catch weight](https://learn.microsoft.com/en-us/training/modules/configure-use-process-manufacturing-dyn365-supply-chain-mgmt/11-catch-weight), [two units stocked side by side](https://help.sap.com/saphelp_ewm70/helpdata/en/e5/1f8cbba6844be6b43dd79e1fece31b/content.htm), [shelf-life check at receipt](https://learning.sap.com/courses/inventory-management-in-sap-cloud-erp/using-date-checks-in-goods-receipt-processing-1) | A batch is unique for its item, for its item and site, or for the whole company: never per supplier. A serial number may be tracked in stock or recorded only at sale, and the choice is fixed once there are transactions. A batch attribute holds the strength and changes the quantity a recipe needs. Too little life left at receipt is a warning or an error by setting | Vendor documentation |
| Warehouse products' help: [nested units and their tasks](https://help.sap.com/saphelp_ewm70/helpdata/en/47/da7948338a3c84e10000000a42189c/content.htm), [nested licence plates](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/license-plate-build), [receiving a mixed pallet](https://learn.microsoft.com/en-us/dynamics365/supply-chain/warehousing/mixed-license-plate-receiving), [containers that hold containers](https://docs.oracle.com/cd/E26401_01/doc.122/e48828/T210618T210923.htm) | Containers nest. The outermost one is moved as one action, with everything inside. A mixed pallet is received as one structure | Vendor documentation |
| An ERP vendor's help: [minimum and maximum planning by store](https://docs.oracle.com/en/cloud/saas/supply-chain-and-manufacturing/25d/famml/min-max-planning.html) | Each store has its own levels, and is refilled from another store, another site or a supplier | Vendor documentation |
| Selling below zero ([1](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2264208.html), [2](https://help.zenoti.com/en/inventory/inventory-faq-s2/negative-inventory-faq/best-practices.html)) | Products differ: some refuse, some allow the sale and flag it. A balance below zero distorts costs until stock is received | Vendor documentation. No standard exists |
| Floor-system guides ([1](https://umbrex.com/resources/manufacturing-execution-system-playbook/materials-inventory-and-traceable-consumption/), [2](https://blogs.sw.siemens.com/opcenter/manufacturing-execution-systems-mes-and-enterprise-resource-planning-erp-systems-how-they-relate), [3](https://www.automation.com/article/integrating-mes-with-erp-decide-where-planning-sits-first)) | Plans and bills of material go down; actual consumption, scrap and lot genealogy come up. Backflush or measured consumption | Trade articles on ISA-95; the standard itself was not read |
| Sales-channel integration guides ([1](https://www.swell.is/content/multichannel-inventory-sync-guide), [2](https://ecosire.com/blog/real-time-inventory-sync-webhooks-queues), [3](https://nventory.io/blog/how-to-prevent-overselling-multichannel)) | Events plus a regular reconciliation plus idempotent messages. A buffer is a publishing rule. Stock is reserved when the order starts | Vendor articles; they agree with each other |
| [Fabric inspection](https://en.wikipedia.org/wiki/Fabric_inspection) | The four-point system: penalty points for each roll, turned into points per 100 square yards. The buyer sets the limit | Secondary. The standard (ASTM D5430) was not read |
| Textile mill software guides ([1](https://clefincode.com/blog/global-digital-vibes/en/implementing-and-optimizing-erpnext-for-textile-manufacturing), [2](https://uphance.com/blog/what-is-a-textile-erp-software/)) | Two units, weight and length. Rolls of different lengths. Beams with a length left. Dye lots | Vendor articles: weak |
| Seafood software ([1](https://www.inecta.com/seafood), [2](https://aptean.com/insights/blog/key-features-of-seafood-erp)) and a [trade article on shrimp processing](https://www.food-safety.com/articles/10998-shrimp-processing-safety-quality-and-manufacturing-of-raw-and-frozen-products) | Catch weight. Grades by count. Yield and by-products. A trace back to the farm or the receiving lot | Vendor marketing and a trade article: weak |
| Layer-farm software ([1](https://www.poultry.care/modules/layer)) and a [trade article](https://www.fwi.co.uk/livestock/poultry/data-management-helps-egg-producers-to-better-profit) | A flock followed from placement, with its age and deaths. Eggs collected, graded and stocked. Daily feed | Vendor marketing and a trade article: weak. Treating a flock as a lot is the product owner's modelling, not a source's |
| Dark-store guides ([1](https://www.instinctools.com/blog/dark-store-management/), [2](https://unicommerce.com/blog/dark-stores/)) | Stock by bin. First expired, first out. Frequent refills from a hub. Counting all day. A few thousand items in a store | Vendor articles: weak |
| Pharmacy stock guides ([1](https://www.amerisourcebergen.com/insights/pharmacies/taking-stock-inventory-management-best-practices-for-community-pharmacies), [2](https://sps.nhs.uk/articles/managing-medicines-inventory/)) | An opened pack can't go back to the supplier. Expired stock goes to a returns handler | Trade guidance |
| Brewery software guides ([1](https://www.unleashedsoftware.com/industry/brewery-software/brewery-inventory-management-guide/), [2](https://www.goekos.com/role/inventory/)) | Each keg has its own number, tied to the batch inside. One tank fills kegs, bottles and cans. Bonded stock and duty | Vendor marketing: weak. To be checked against excise rules when gap G7 and duty-suspended stock are planned |
| Paint ERP feature lists ([1](https://www.batchmaster.com/erp-for-paints-coatings-manufacturing), [2](https://www.pcimag.com/articles/86813-erp-systems-for-coatings-manufacturers-must-have)) | Density, tinting, shelf life, hazardous storage | Vendor marketing: weak. It agrees with design §4.1 |

**From general industry knowledge, not found in a search on 3 Dec:** two-step transfers with stock in transit; an assorted carton sold as its own item; duty suspension; selling part of a pack at a pharmacy counter; a supplier that restarts its lot numbers with each order. Each is checked when its gap is planned, as [design §17](inventory-design.md#17-references) asks.
