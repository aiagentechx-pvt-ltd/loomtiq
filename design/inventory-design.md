# Inventory core: design

| | |
| --- | --- |
| Status | Accepted by the CTO office, 25 Nov 2026 (D12), with the additions in [ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md). Changes to the model need an ADR |
| Scope | The industry-neutral inventory core of loomtiq (`core/inventory`), and how industry packs and edition modules extend it. |
| Decision record | [ADR-0004](decisions/0004-inventory-core.md) |
| Related | [Platform plan](platform-plan.md), [ADR-0008 idempotent commands](decisions/0008-idempotent-commands.md), [requirements baseline](requirements-baseline.md) |

## 1. Summary

Inventory built on mutable balances cannot be fixed in place. Stock state ends up spread over several services and many tables, quantities are edited where they sit, history lives in many different logs, and a goods receipt and its stock are written by different services over HTTP. We build inventory from scratch as one module of the new platform. One design must serve apparel, paints and other process industries, food and discrete manufacturing. Each industry configures that design; nobody forks it.

The design in one paragraph: **every stock change is an immutable, double-entry movement between two stock keys**. A stock key is one interned combination of item, variant, location, lot, serial, handling unit, status and owner. Balances are a projection of the movements, updated in the same database transaction. Every write is an idempotent command through the platform's single write path. Industries differ only through **packs** (versioned configuration: attribute definitions, unit conversions, handling-unit types, movement and reason codes, allocation strategies) and through **edition modules** built on top of the core (cutting, tinting, formulas). Nothing about an industry lives in core code.

## 2. Why a new model: the failure modes it avoids

These are known failure modes of stock-keeping software in manufacturing and warehouses. Each is a reason for a decision in this design.

| # | Failure mode | Consequence | How loomtiq avoids it |
| --- | --- | --- | --- |
| 1 | No single source of truth for stock: stock state is split across several services, and on-hand, allocated and issued quantities sit as columns on stock rows and again on item lines | Two services can disagree on what is in stock. No one can answer "what was on hand on 1 March?" | One ledger and one balance projection ([§6.3](#63-stock-keys-and-double-entry-movements), [§6.13](#613-balances)) |
| 2 | Quantities are edited in place, and history is scattered over many separate logs | Counts can't be reproduced or reconciled. Audits rely on whichever log a developer remembered to write. | Immutable double-entry movements; balances are a projection ([§6.3](#63-stock-keys-and-double-entry-movements), [§6.14](#614-history-and-as-of-queries)) |
| 3 | Writes cross services without a transaction: one service creates another's inventory records over HTTP | A failure between the local write and the remote call leaves a packing list or GRN without inventory, or the reverse. Consistency depends on retries and manual data fixes. | The document and its stock commit in one transaction ([§8](#8-the-posting-path)) |
| 4 | Configuration nobody can trust: each service carries credentials and settings for systems it doesn't use | No one can say which dependencies are live. | Modules depend on each other only through `index.ts` ([ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md)) |
| 5 | Quantity types disagree between services: the same count is a small integer in one place and a wide decimal in another | Silent overflow and rounding when values cross services. A large order cannot be stored. | Quantities are decimal strings with a unit ([§6.4](#64-quantities-and-units), [ADR-0014](decisions/0014-quantity-and-money.md)) |
| 6 | Units are free text, with no foreign key and more than one vocabulary | Mixing yards and metres, or cones and kilograms, is undetectable. | Units are master data with conversions in the pack ([§6.4](#64-quantities-and-units)) |
| 7 | Dates are stored as strings | Sorting, FEFO and ageing are unreliable. | Business dates are plain dates and instants are UTC (root rule 4; [§6.14](#614-history-and-as-of-queries)) |
| 8 | No referential integrity: entities declare no relations, and the same code has different lengths in different tables | Orphans and duplicates accumulate. | Foreign keys inside a module ([ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md)) |
| 9 | Tenancy is inconsistent: some tables carry a company code, some a numeric id, some neither, and a filter that drops an undefined value turns a scoped query into an unscoped one | Cross-company data leaks are one missing parameter away. Isolation is not enforced by the database. | Row-level security on every table (root rule 1; [§13](#13-security)) |
| 10 | Industry rules are hard-coded: package formats as a code enum, shade as a short string | Paints (litres to kg by density, expiry, drums) or food (catch weight, expiry) need code forks. | Packs and edition modules ([§10](#10-how-industries-plug-in)) |
| 11 | Status is a set of flags, such as a disposal flag, a usable flag, a freeze status and an active status | Quarantined or blocked stock can be allocated by any query that forgets a flag. | Status is part of the stock key ([§6.9](#69-inventory-status)) |
| 12 | Concurrency and retries are ad hoc: expiring locks, a version flag per row, an idempotency key on one table only, and no offline queue on the handheld | A scanner that retries on weak Wi-Fi can post twice. Lock expiry under load can let two pickers take the same stock. | Conditional updates in the posting transaction and idempotent commands ([§8](#8-the-posting-path), [ADR-0008](decisions/0008-idempotent-commands.md)) |
| 13 | Large, mixed-purpose files: allocation logic in very large files | Allocation logic is hard to review and test. | One purpose per function and file (readability rules R5 and R24) |

**Conclusion.** The defects are in the model itself: mutable balances, split ownership, free-text units and flag-based status. Code quality is a secondary issue. A refactor would keep the model, so the model is replaced, not refactored. We also follow the owner's decision not to migrate data from earlier systems ([ADR-0006](decisions/0006-greenfield-onboarding.md)), so the new model carries no schema from them.

## 3. Goals and non-goals

### Goals

| ID | Goal |
| --- | --- |
| G1 | **One truth.** The movement ledger is the only record of stock. Every balance, report and valuation is derived from it and can be rebuilt from it. |
| G2 | **Exact.** Quantities are decimals that always travel with their unit. No floating point anywhere in storage, transport or arithmetic. |
| G3 | **Multi-industry by data.** Apparel, paints, food and discrete products run on the same tables and code. A new industry is a pack plus optional edition modules, never a core change. |
| G4 | **Correct under concurrency, retries and offline devices.** Every command is idempotent. Stock never goes negative where policy forbids it, even with many pickers and scanners at once. |
| G5 | **Traceable.** Every unit can be traced back to its supplier lot and forward to its customer shipment, with who, when, why and which device. |
| G6 | **Reproducible.** On-hand, value and status as of any past instant can be answered exactly. |
| G7 | **Fast.** The service levels in §4.2 hold at the design volumes. |
| G8 | **Isolated.** Tenant isolation is enforced by PostgreSQL row-level security, not by query parameters. |
| G9 | **Reconcilable.** Inventory value reconciles to the general ledger, and the ledger reconciles to the balances, every night, automatically. |

### Non-goals for the first release

Each of these can come later without changing the model.

- Warehouse optimisation: slotting, wave planning, labour management, travel-path picking.
- Material requirements planning and finite-capacity scheduling.
- Standard costing and cost roll-ups. FIFO and moving average come first (§6.15).
- EDI ship notices, RFID and voice picking.
- Moving stock between tenants.
- Migrating data from clients' earlier systems ([ADR-0006](decisions/0006-greenfield-onboarding.md)). Onboarding loads masters and opening balances through the import toolkit.

## 4. Requirements

### 4.1 What each industry forces the model to support

The rows below describe common industry practice and our inference from it.

| Concept | Apparel | Paints / process | Food | Discrete / electronics | How the core handles it |
| --- | --- | --- | --- | --- | --- |
| Variants of one item | Required: style × colour × size | Light: pack size, colour base | Light: grade, cut | Revision, configuration | Variant axes defined on the item (§6.2). Established ERPs model product dimensions such as configuration, size, style, colour and version |
| Unit conversion | Fixed (pieces, dozens, metres) plus item-specific (metres per roll) | **Lot-specific density**, litres ↔ kg | **Catch weight**: count and weight both captured | Fixed | Four conversion tiers (§6.4) |
| Lot or batch with attributes | Dye lot: shade, width, GSM, shrinkage | Batch: viscosity, density, ΔE, solids | Harvest or production batch: origin, harvest date | Date code | Lot with typed attributes from the pack (§6.5) |
| Serial numbers | Rare | Rare | Rare | Required | Optional tracking dimension (§6.6) |
| Expiry and FEFO | No | Required | Required | Rare | Lot expiry plus the FEFO strategy (§6.12) |
| Quality status | Fabric inspection, relaxation hold | Quarantine until QC release | Quarantine, hold | Inspection | Status dimension, separate from location (§6.9). Established ERPs distinguish unrestricted, quality-inspection and blocked stock, and treat inventory status as a storage dimension |
| Containers | Roll, cone, bale, bundle, carton, prepack | Can, drum, IBC, pallet | Crate, tray, pallet | Reel, tray, pallet | Handling units with types from the pack (§6.7) |
| Stock at a subcontractor | Required: embroidery, print, wash, CMT | Toll blending | Rare | Common (EMS) | Subcontractor location plus owner (§6.8, §6.10). Established ERPs keep subcontractor stock as a separate owner-based stock type |
| Consigned or customer-owned stock | Customer-supplied fabric (CMT) | Customer-supplied raw material | Rare | Vendor-managed | Owner dimension (§6.10). Established ERPs store an owner on each stock record |
| Co-products and by-products | Offcuts (minor) | Required | Required (cut yields) | Rare | Production posting with several outputs and genealogy (§6.5) |
| Work in progress | By operation (cut, sew, wash, finish) | By batch stage | By process stage | By routing step | Stock in production locations (§6.8) |
| Hazardous goods | No | GHS/SDS, UN numbers | Allergens | RoHS | Item attributes plus pack validation rules |
| Stock kept for one order | Required: fabric bought for one buyer PO | Sometimes: customer-specific batches | Rare | Project stock | Segment dimension and `order_transfer` ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)). Established ERPs call it sales-order stock or project stock |

**Must not preclude (not on the roadmap):** pharma and life sciences need expiry and retest dates, QA release, recall through genealogy and serials. The model supports each of these ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)); no pharma-specific work is planned.

### 4.2 Service levels and design volumes

These targets are design assumptions. They must be confirmed against pilot data in milestone M0 (§14) and adjusted by ADR if they move. They assume stock moves at stage boundaries, while operation-level scans are tracking events (§6.13). If a client needs every operation scan to move stock, the volumes must be re-measured.

| Measure | Target |
| --- | --- |
| Post a single-line movement command (idempotency check, balance, ledger, outbox, audit) | p95 ≤ 150 ms, p99 ≤ 400 ms at the API |
| Post a 500-line command (for example a GRN or a carton build) | p95 ≤ 2 s |
| On-hand query for one item at one branch | p95 ≤ 50 ms |
| Available-to-promise check | p95 ≤ 100 ms |
| Sustained write rate per database | 200 movement lines/s, with 1,000 lines/s bursts for 60 s (shift start) |
| Ledger size | 500 million lines over 5 years per database, without degrading the targets above |
| Ledger vs balance drift | Exactly 0. Any drift pages the on-call engineer. |
| Offline device queue | At least 8 hours of scans, replayed without duplicates |
| Recovery | Follows the platform: point-in-time recovery, with RPO and RTO set in the platform plan |

## 5. Vocabulary

| Term | Meaning |
| --- | --- |
| Item | Something we stock: a material, a component, a product. Holds its base unit and its tracking policy. |
| Variant | One combination of an item's variant axes (for example colour NAVY, size M). An item without axes has one implicit variant. |
| Dimension | A property that splits stock: variant, location, lot, serial, handling unit, status, owner. |
| Stock key | One interned combination of dimension values. All stock is held "at" a stock key. |
| Movement | One business event that moves stock (a receipt, a transfer, an issue). It has one or more lines. |
| Movement line | Quantity moved from one stock key to another. Immutable. |
| Movement type | A registered kind of movement with rules about which locations and statuses it may touch. |
| Balance | Current quantity at a stock key, kept in step with the ledger. |
| Reservation | A claim on future or current stock for a demand (an order, a work order). Soft or hard. |
| Allocation | Turning a reservation into specific stock keys, using a strategy (FIFO, FEFO, shade-match…). |
| Handling unit (HU) | A physical container with an identity: roll, carton, drum, pallet. It can nest. |
| Pack | A versioned bundle of configuration for an industry (or a country). It contains no code. |
| Edition | loomtiq configured for one industry, for example the apparel edition: the core modules, that industry's modules and its packs, switched on by configuration. |

## 6. Model

### 6.1 Dimensions and tracking policy

We split stock by three groups of dimensions, as established ERPs do with their product, storage and tracking dimension groups:

| Group | Dimensions | Always on? |
| --- | --- | --- |
| Product | item, variant | Yes |
| Storage | branch (site), location, handling unit, status | Branch, location and status: yes. Handling unit: per policy |
| Tracking | lot, serial, owner, segment | Owner: yes (default "own"). Lot, serial and segment: per policy. A segment is an order, project or contract reference; stock in a segment serves only that segment's demand ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)) |

Each item has a **tracking policy** (chosen from templates the pack provides). It sets:

- which optional dimensions are active (lot, serial, handling unit);
- whether lot and expiry are required at receipt;
- whether the item is catch-weight;
- whether the item is status-controlled (new receipts land in quality hold). A receipt line may also ask to be held (`holdForInspection` on the receive line, [ADR-0025](decisions/0025-purchasing-and-goods-receipt.md) amendment of 20 Dec 2026); it lands in quality hold, reason `awaiting_qc`, whatever the policy;
- the negative-stock rule (`block`, the default, or `allow` for named location types such as production backflush);
- the default allocation strategy.

The policy is versioned. Changing it never rewrites history. It applies to movements posted after the change, and a change that would strand existing stock (for example turning on lot tracking while untracked stock exists) is refused until that stock is zero or reclassified by a movement.

### 6.2 Items and variants

- `item` holds identity, base unit, unit class, tracking policy and item class. Size and colour are **never** encoded in the item code.
- `variant_axis` defines an axis on an item class: code, type (enumerated or numeric), the allowed value list or scale, and display order. Apparel defines `colour` and `size` (with size scales such as S–XXL or 28–40). Paints define `pack_size` and `colour_base`. Discrete products define `revision`.
- `item_variant` is one row per allowed combination, created on demand. It has its own optional SKU and GTIN, but **the SKU is a label, not the identity**.
- Apparel grid entry (colour × size) is a screen in the apparel edition that expands into variant lines. The core sees ordinary lines.

### 6.3 Stock keys and double-entry movements

**Stock key.** `stock_key` interns each distinct dimension tuple once: tenant, company, branch, item, variant, location, lot, serial, HU, status, owner kind and owner party. A unique index uses `NULLS NOT DISTINCT` (PostgreSQL 15+), so a missing lot is one value. Ledger lines and balances refer to a `stock_key_id`. This keeps the hot tables narrow and the balance key a single integer. Established ERPs use the same idea with inventory dimension IDs.

**Double entry.** Every movement line has a **from key**, a **to key** and one quantity. Stock never appears or disappears; it moves between real and virtual locations:

| Business event | From | To |
| --- | --- | --- |
| Goods receipt | `supplier` (virtual) | receiving location, status per policy |
| Quality release | receiving, `quality_hold` | same location, `available` |
| Put-away | receiving location | storage bin |
| Issue to production | storage bin | production location (WIP), same item |
| Consumption | production location (WIP) | `consumption` (virtual), input item |
| Production output | `production_output` (virtual) | storage or the next production location, output item, with genealogy |
| Send to subcontractor | storage | subcontractor location (owner stays "own"), same item |
| Receive from subcontractor, item changed (embroidery, print, wash) | subcontractor location → `consumption` for the sent item; `production_output` → receiving for the returned item | |
| Shipment | dispatch staging | `customer` (virtual) |
| Count loss or scrap | storage | `adjustment` or `scrap` (virtual), with a reason |
| Branch transfer | branch A storage | `in_transit`, then branch B receiving |
| Opening balance at onboarding | `opening` (virtual) | storage, at the cutover business date |

**Transformation.** One production posting (or subcontract return) holds both sides: consumption lines for every input item, and output lines for every output item, co-product and by-product. The same movement records `lot_link` rows from input lots to output lots (§6.5). So fabric → cut parts → garments, and resin + pigment → paint batch → filled cans, are each one atomic, traceable event. WIP is only what has been issued and not yet consumed.

**Conservation invariant.** For each item and variant, the sum over all stock keys, virtual ones included, is zero over all time. This holds through transformations, because each item is balanced on its own: inputs end in `consumption` and outputs begin in `production_output`. The transformation itself is captured by genealogy, not by quantities crossing items. A mutable-balance design cannot offer a global check like this.

**Corrections.** Nothing is edited. A wrong movement is fixed by a **reversal** movement that points to the original, then a new correct movement. A reversal and its original net to zero.

### 6.4 Quantities and units

We follow [technical plan](technical-plan.md) D14 and [ADR-0014](decisions/0014-quantity-and-money.md), which are already built in `platform/quantity`:

- Every quantity is stored as `NUMERIC(20,6)` in the unit it was entered in, with that unit's ID, **plus** `base_qty` in the item's base unit, so stock always sums in one unit.
- Arithmetic uses `platform/decimal`. JSON carries decimals as strings. A JavaScript `number` never holds a quantity.

Conversion happens on write, in four tiers. The tier used and the factor applied are **stored on the movement line**, so history is reproducible even after a conversion changes.

| Tier | Example | Source |
| --- | --- | --- |
| 1. Standard | m ↔ cm, kg ↔ g | Platform unit table (UN/ECE Recommendation 20 codes) |
| 2. Item | 1 carton = 12 pieces; 1 cone = 2.5 kg nominal | Item conversion table (reference module) |
| 3. Lot | 1 L = 1.32 kg for batch B-0412 (density); roll R-88 = 104.7 m actual | A lot or HU attribute flagged as a conversion factor |
| 4. Catch weight | 40 pieces = 92.4 kg; 1 roll = 23.8 kg and 104.7 m | Both quantities captured; neither derived from the other |

Rounding: each item has a base-unit precision. A conversion that leaves a residue below that precision is rounded with the item's rounding rule. The residue is never carried in a hidden column.

### 6.5 Lots, attributes and genealogy

- `lot` holds item, lot code (unique per tenant, item and supplier), supplier lot, manufacture date, expiry date and retest date (each a `date`, never text), origin and status.
- **Attribute source and history** ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)). An attribute definition says whether values come from the supplier, are measured, or both; allocation uses the measured value when one exists. Values are never overwritten: a change adds a new value with who, when, why and source, and the previous value stays readable.
- **Attributes are typed, not JSON.** `attribute_definition` comes from the pack: code, value type (text, decimal with unit, date, boolean, enumerated), required-at-receipt flag, `is_allocation_key` and `is_conversion_factor`. Values live in `lot_attribute` with one typed column per value type (`value_decimal NUMERIC(20,6)`, `value_text`, `value_date`, `value_bool`).
  - Why not `jsonb`? JSON numbers parse to floating point in JavaScript, which breaks G2. We also need indexed range queries ("width between 58 and 60 inches", "ΔE ≤ 1.0") for allocation. Technical plan D14 already forbids quantities in JSON.
- **Genealogy.** A production posting records `lot_link (parent_lot, child_lot, quantity, movement_id)` for every consumed input and produced output. That covers co-products, by-products, splits and merges. Backward and forward trace are recursive queries over `lot_link` and the ledger.

### 6.6 Serials

Serial tracking is turned on per item policy. A serial-tracked stock key always holds 0 or 1. `serial` holds the current state (location key, status) for fast lookup, maintained with the ledger in the same transaction.

### 6.7 Handling units

- `handling_unit`: ID, code (SSCC or a code from a numbering template), HU type (from the pack: roll, cone, bale, bundle, carton, drum, IBC, pallet), parent HU, and an open, closed or consumed state. HU attributes use the same typed attribute table as lots.
- When the policy enables it, the HU is part of the stock key. Moving an HU posts one line per content key in a single movement. A pack sets the maximum contents per HU type so one move stays bounded.
- Apparel mapping: a fabric **roll** is an HU of type `roll` with its own attributes (actual length, actual width, shade band, 4-point inspection score). The **dye lot** is the lot. A cut **bundle** is an HU of type `bundle` with a ticket barcode. A **carton** is an HU, and a **prepack** (solid or ratio) is a carton template from the pack.
- Per-roll values (shade group, measured width and length, four-point score) are **HU attributes**, not lot attributes: one dye lot splits into shade groups after segregation.
- Paints mapping: a **drum** or **IBC** is an HU, and the batch is the lot. Filling cans from a bulk batch is a production posting with genealogy.

### 6.8 Locations

- A tree per branch: site, warehouse, zone, rack, bin. Level names come from settings.
- A warehouse-level location has a **store class** from the pack (raw material, finished goods, production floor, dry room, MRO…). It lists the item classes the store may hold and the movement types that may touch it, and the posting engine enforces it ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)).
- `location_type` is a fixed core list.
  - Physical: `storage`, `receiving`, `staging`, `production`, `quality`, `subcontractor`, `in_transit`.
  - Virtual sources and sinks: `supplier`, `customer`, `consumption`, `production_output`, `adjustment`, `scrap`, `opening`.
- `in_transit` and every virtual location are created automatically per branch. A `subcontractor` location is created per vendor and branch.
- Capacity (weight, volume, item count) is a set of optional typed attributes. Capacity checks are a put-away rule, not a hard database constraint.

### 6.9 Inventory status

A small fixed core set: `available`, `quality_hold`, `blocked`, `damaged`.

- Only `available` counts toward available-to-promise and allocation. This rule is enforced in the allocation query, and tested.
- **Why statuses are fixed:** the meaning of each one is enforced by code (what can be allocated or shipped). New statuses would need new code.
- Packs add **reason codes** within a status, not new statuses. The reason is part of the stock key ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)), so balances can be read by status and reason. For example, apparel uses `quality_hold` with reason `fabric_relaxation` and a release-after time. Paints use `quality_hold` with reason `awaiting_qc`.
- A status change is a movement (same location, different status), so it is audited and reversible like any other.

### 6.10 Ownership

The owner dimension is one of `own`, `vendor_consigned` or `customer_supplied`, plus a party ID for the two non-own kinds.

- Subcontracting does **not** change ownership. Our stock sits at the subcontractor's location, as established ERPs model it with a special stock type for subcontractors.
- CMT customer fabric is `customer_supplied` with the customer as the party. It is excluded from our valuation.

### 6.11 Movement types

Movement types are **data**, held in a registry. Each type declares:

- allowed from and to location types;
- allowed status in and status out;
- whether it needs a reason code or a source document type;
- whether it affects valuation;
- whether it is reversible;
- the permission key.

The core ships these types:

| Type | Purpose |
| --- | --- |
| `receipt` | Goods received |
| `return_to_vendor` | Send back to supplier |
| `put_away` | Receiving to storage |
| `transfer` | Within one branch |
| `transfer_out` / `transfer_in` | Between branches, through `in_transit` |
| `status_change` | Hold, release, block |
| `issue_production` | Storage to WIP, same item |
| `production` | One transformation: consumption lines (WIP → `consumption`) plus output lines (`production_output` → storage or next WIP), with genealogy |
| `subcontract_send` / `subcontract_receive` | To and from a subcontractor. A receive that changes the item carries consumption and output lines, as `production` does |
| `opening_balance` | From `opening` to storage at onboarding ([ADR-0006](decisions/0006-greenfield-onboarding.md)). Needs the tenant's cutover business date, and creates cost layers at the imported unit cost. Not reported as shrinkage or adjustment |
| `ship` | To the customer |
| `customer_return` | From the customer |
| `adjustment` | Count variance or correction, needs a reason |
| `scrap` | Disposal, needs a reason |
| `pack` / `unpack` | Into or out of a handling unit |
| `reversal` | Cancels a posted movement |
| `return_production` | Leftovers and end-bits back from the floor, by measured quantity ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)) |
| `issue_general` | Issue to a cost centre without a job |
| `order_transfer` | Between segments, with a reason |

An inbound document (a packing list, an ASN) can be **voided** before anything is posted from it, instead of deleting rows. Movements that need approval are posted only after the core `approvals` module approves them, so the ledger never holds pending lines.

A pack can register **sub-types** (for example apparel `issue_cutting` under `issue_production`). A sub-type can narrow its parent's rules but can never widen them. The posting engine is the same code for every type.

### 6.12 Reservations, allocation and picking

- `reservation`: the demand reference (module, document, line), a **partial dimension spec** (item and branch at minimum; optionally variant, lot, status, owner, or attribute constraints such as "one shade band"), the quantity, `soft` or `hard`, and an expiry.
  - A soft reservation earmarks quantity.
  - A hard reservation is tied to specific stock keys.
  - Expired reservations are released by a scheduled job.
- **Available to promise** at a key = balance − hard reservations − open picks, counting only `available` status.
- **Allocation is a configured policy, never a fixed order** ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md)). Every allocation runs four steps:
  1. **Eligibility** (hard filters): status `available`; segment matches; not expired; not past its retest date; remaining shelf life at the demand's required date is at least the minimum; the demand's requirement predicates hold.
  2. **Consistency:** none, same lot, or the same value of an allocation-key attribute (shade group, batch) across the demand.
  3. **Order:** FIFO by receipt date, FEFO by expiry, nearest location, fewest handling units, or smallest remnant first.
  4. **Tie-break:** by stock key id, always last, so the result is deterministic.
- The policy for a demand comes from the decision table `inventory.allocation_policy` in `platform/rules`, by precedence: demand type, buyer, item class, branch, default. Packs seed the defaults (apparel: shade-consistent then FIFO; paints: batch-consistent then FEFO).
- **Requirement predicates** on a demand line (equals, one of, at least, at most, between, within ± a percentage, same across the demand) come from the decision table `inventory.requirement` by the same precedence, plus any the planning module adds (for example the marker width). Predicates read the handling unit's attribute first, then the lot's.
- Each strategy is a pure function over a candidate set, in a registry, property-tested in isolation and as a pipeline. Packs and rules choose and parameterise strategies; a new kind of strategy is a core change.
- Every reservation records the policy id and version that produced it. A preview shows why each candidate was taken or skipped. A manual override needs a reason, is audited, and can never select stock that fails eligibility.
- A hard reservation may name a whole handling unit, freezing every stock key inside it.
- Picking turns a hard reservation into pick tasks. Confirming a pick posts the movement and consumes the reservation in one transaction.

### 6.13 Balances

`balance (stock_key_id, qty_base, qty_secondary, reserved_base, version, last_line_id)`:

- It is updated in the **same transaction** as the ledger lines. There is no eventual consistency for on-hand.
- **Decrements are conditional updates**, which PostgreSQL applies atomically without explicit locks or Redis:
  - An **unreserved** decrement (a transfer, an issue without a reservation, a scrap) must leave the hard-reserved quantity untouched: `qty_base - reserved_base - delta >= 0`. Otherwise an unplanned issue could take stock already promised to an order.
  - A **pick that consumes its own reservation** decrements `qty_base` and `reserved_base` by the same delta, with the condition `reserved_base - delta >= 0`.
  - Where the tracking policy allows negative stock for that location type, there is no condition.
  - Soft reservations do not touch `reserved_base`; they are checked in the available-to-promise calculation only.
- **Virtual sources and sinks** (`supplier`, `customer`, `consumption`, `production_output`, `adjustment`, `scrap`, `opening`) have **no balance rows**. They are only needed for the conservation check, which reads the ledger. This removes the hottest rows from the write path.
- **What moves stock on the floor.** An operation scan on a bundle (sewing operation 1, 2, 3…) is a **tracking event** in the apparel `tracking` module, not a stock movement. Inventory moves only at **stage boundaries**: cut to sewing line, sewing to finishing, finishing to packing, out to and back from a subcontractor. This keeps ledger volume proportional to stages, not to operations per bundle, and is an explicit assumption behind §4.2.
- **Hot keys.** Busy production locations (one line receiving every bundle) can still be hot. Striping is allowed only on keys whose policy permits negative stock, which production locations do (§6.1). Their balance is split into N sub-rows, chosen by a hash of the command ID, and summed on read. Because there is no non-negative condition to check, no lock is needed. Keys that must never go negative are never striped.

### 6.14 History and as-of queries

- The ledger is range-partitioned by month on `posted_at`. Partitions are created ahead by a scheduled job.
- A daily snapshot of each non-zero balance is written after midnight per branch time zone. "As of instant T" = the latest snapshot before T, plus the ledger lines between that snapshot and T.
- A posting may carry a **business date** earlier than its posting instant (backdating). It is allowed only into an open period (`platform/periods`). The instant is what orders events, and the business date is what reports group on. Technical plan D35 keeps these two apart, and so do we.

### 6.15 Valuation (milestone M4)

- `cost_layer` rows are created by valuing receipts and consumed by valuing issues. The method is FIFO or moving average, chosen per item and company. Standard cost comes later.
- Layers are immutable. A landed-cost correction is a revaluation entry.
- Valuation entries are written in the posting transaction. They go out through the outbox to the system that keeps the general ledger, so it can be reconciled every night (G9).
- Customer-supplied and consigned stock is not valued.

### 6.16 Counting

**Amended by [ADR-0029](decisions/0029-stock-count-with-freeze.md) (accepted 14 Dec 2026).**

- A stock count can be ad hoc or blind. Cycle counts (ABC frequency) come later.
- **A stock count freezes its scope.** The scope is the named `storage`, `staging` and `quality` places and every active place under them, fixed when the count opens, and optionally a list of items. From opening until the count is posted or cancelled (states `counting` and `review`), a movement with a line on a frozen place, for an item in scope, is refused with `stock_frozen_by_count`. Allocation and release are not movements and still work. Two counts may not share a place.
- The expected quantity is the on-hand quantity in base units when the count opens, stored on the count line. Posting checks that it still holds.
- Variances post as `adjustment` movements with the reason `count_variance`, in batches of at most 500 lines, in one transaction. The count's size is a pack setting (apparel 5,000), separate from the 500-line command limit. The person who posts must not have counted any line. A variance threshold that needs further approval is a workflow rule, still open (M3-Q6).

### 6.17 Scanning and identifiers

- A single **barcode resolver** turns any scanned string into a typed reference: item or variant (GTIN), lot, serial, HU (SSCC or internal code) or location. It parses GS1 application identifiers: (01) GTIN, (10) batch, (17) expiry, (00) SSCC, (21) serial.
- Internal codes come from `platform/numbering` templates, so their structure is known. Codes that may be printed offline (bundle, carton and handling-unit labels) use the **leased-range** template type: a device leases a block in advance, and the block is not gapless ([ADR-0005](decisions/0005-native-expo-field-app.md)). Legal document numbers stay gapless and server-issued.
- Validators per type run before a scan reaches domain code. The idea comes from technical plan D24.
- Under greenfield onboarding no codes from clients' earlier systems are printed on the floor. The resolver still has a pluggable mapping for imported external codes (for example a customer's carton labels).

## 7. Commands, queries and events

**Every command goes through `platform/write`.** That gives it:

- a permission check;
- validation against the zod contract;
- branch scope from the session;
- an idempotency receipt ([ADR-0008](decisions/0008-idempotent-commands.md));
- audit.

The inventory module writes its outbox events itself, through `platform/connect`, in the same transaction. the `platform/write` rules keep outbox events out of the write path, and we keep that split.

Every command carries a client-generated `commandId` (UUIDv7).

| Commands |
| --- |
| `ReceiveStock`, `PutAway`, `Transfer`, `TransferBetweenBranches`, `MoveHandlingUnit`, `Pack`, `Unpack` |
| `ChangeStatus`, `IssueToProduction`, `RecordProduction` (consumption and output in one command), `SendToSubcontractor`, `ReceiveFromSubcontractor` |
| `Ship`, `ReceiveCustomerReturn`, `Adjust`, `Scrap`, `Reverse`, `PostOpeningBalance` (onboarding only) |
| `OpenCount`, `RecordCount`, `FinishCount`, `PostCount`, `CancelCount` ([ADR-0029](decisions/0029-stock-count-with-freeze.md), accepted; they replace the single `PostCount`) |
| `Reserve`, `ReleaseReservation`, `Allocate`, `ConfirmPick` |

| Queries |
| --- |
| `OnHand(dimension filter, asOf?)`, `AvailableToPromise`, `Ledger(key or item, period)` |
| `TraceBackward` / `TraceForward` (lot, serial or HU), `HandlingUnitContents`, `LocationContents` |
| `ExpiringStock(window)`, `StockAgeing(status)` |

**Events** are versioned, published from the outbox, and at-least-once, so consumers deduplicate:

| Event | When |
| --- | --- |
| `inventory.stock_moved.v1` | One per movement, with its lines |
| `inventory.status_changed.v1` | A status change |
| `inventory.reservation_changed.v1` | A reservation is created, changed or released |
| `inventory.lot_created.v1` | A new lot |
| `inventory.count_posted.v1` | A count is posted |

**Errors are structured**, so screens and devices can act on them:

| Error | Carries |
| --- | --- |
| `insufficient_stock` | Available quantity and stock key |
| `status_not_allowed` | The status that blocked the command |
| `policy_violation` | Which rule failed |
| `version_conflict` | The current version |
| `idempotency_conflict` | Same `commandId`, different payload |
| `period_closed` | The closed period |
| `stock_frozen_by_count` | The stock count, the place and the item that froze the movement ([ADR-0029](decisions/0029-stock-count-with-freeze.md), accepted) |

## 8. The posting path

This is the critical path. It runs as one database transaction at `READ COMMITTED`:

1. **Contract and permission.** `platform/write` validates the payload and the user's permission and branch scope.
2. **Idempotency.** Insert the receipt `(tenant, commandId, payload hash)` with `ON CONFLICT DO NOTHING`. If a receipt already exists with the same hash, return its stored result. If the hash differs, return `idempotency_conflict`.
3. **Resolve keys.** Upsert the stock keys the lines need (interned).
4. **Convert.** Convert each quantity to the base unit, and record the tier and factor on the line.
5. **Apply balances in a fixed order.** Sort the affected balance keys by ID to rule out deadlocks. Then apply conditional decrements and upsert increments, using the reservation-aware conditions in §6.13. Any decrement that fails its condition aborts the command with `insufficient_stock`, reporting the unreserved available quantity.
6. **Append.** Check that no stock count freezes the stock (`assertStockNotFrozen`: one read of the freezing counts on the lines' places, with no lock; opening a count locks the balance rows in scope so no posting lands between its snapshot and its freeze; [ADR-0029](decisions/0029-stock-count-with-freeze.md), accepted). Then insert the movement header and its lines. The check sits in the two functions that append, `storeMoveLedger` and `storeInboundLedger`, so every movement passes it.
7. **Side records.** Consume reservations, update serial state, write lot links and valuation entries.
8. **Publish.** Write the outbox events and the audit rows.
9. **Commit.**

Supporting rules:

- **Timeouts** follow the platform's database roles (technical plan D6): statement 15 s, lock 3 s.
- **Retries.** A deadlock, serialization failure or lock timeout is retried up to 3 times with jittered backoff. Retrying is safe because of step 2.
- **Raw SQL.** The conditional updates in step 5 need SQL that Drizzle's builder cannot express cleanly. They live in one reviewed file, `posting.sql-escape.ts`, under the platform's raw-SQL rule.
- **Database guarantees.** The ledger table has no `UPDATE` or `DELETE` grant for the application role, and a trigger rejects both, following the pattern of the audit table.

## 9. Physical schema (PostgreSQL 18, schema `inventory`)

Every table has `tenant_id` and forced row-level security (`platform/tenancy`). It also has the standard columns from `platform/db` and passes the two-tenant isolation suite.

**Amended by [ADR-0027](decisions/0027-item-master-in-master-data.md) (30 Nov 2026).** `item` and `item_variant` are owned by `core/master-data`. Inventory keeps the read-only copies `item_copy` and `item_variant_copy`, refreshed in master data's write transaction, and its stock key's foreign keys point at them. Variant axes and the item class go to master data as well. The tracking policy stays here, keyed by the item's ID. A reference to another module's row is a checked ID ([ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md) as amended), not a foreign key.

| Table | Key columns | Notes |
| --- | --- | --- |
| `item` | id, item_class_id, base_uom_id, tracking_policy_id | Masters: inactivated, never deleted |
| `variant_axis`, `variant_axis_value`, `item_variant` | item_id, axis values | Unique per item and value combination |
| `tracking_policy` (versioned) | flags, negative-stock rule, default strategy | Effective-dated |
| `location` | branch_id, parent_id, location_type, code | Tree, plus a path column for subtree queries |
| `lot`, `lot_attribute`, `lot_link` | item_id, code; attribute_definition_id, typed values; parent and child lot | Index on (attribute_definition_id, value_decimal) and (…, value_text) |
| `serial` | item_id, serial_no, current stock_key_id | Unique per tenant, item and serial |
| `handling_unit`, `hu_attribute` | code, hu_type, parent_hu_id, state | Unique code per tenant |
| `stock_key` | tenant, company, branch, item, variant, location, lot, serial, hu, status, owner kind and party, segment, status reason (ADR-0011) | Unique with `NULLS NOT DISTINCT` |
| `movement` | id (UUIDv7), movement_type, command_id, business_date, posted_at, source document, reversal_of | Partitioned by month |
| `movement_line` | movement_id, from_key, to_key, qty, uom_id, base_qty, secondary_qty, conversion tier and factor | Partitioned by month; append-only |
| `balance` | stock_key_id, stripe, qty_base, qty_secondary, reserved_base, version | Primary key (stock_key_id, stripe) |
| `balance_snapshot` | snapshot_date, stock_key_id, qty_base, qty_secondary | Partitioned by month |
| `reservation`, `pick_task` | demand reference, dimension spec, qty, kind, expires_at | |
| `stock_count`, `stock_count_location`, `stock_count_item`, `stock_count_line` | number, state, blind; count and place; count and item; count, stock key, expected base quantity, counted quantity | Replace `count_document` and `count_line` ([ADR-0029](decisions/0029-stock-count-with-freeze.md), accepted). Posts its variances as adjustments |
| `cost_layer`, `valuation_entry` (M4) | | Immutable |
| `movement_type`, `reason_code`, `attribute_definition`, `hu_type`, `allocation_strategy_config` | | Pack-loaded configuration, versioned per pack |

Cross-module references (party, work order, sales order) are IDs checked through the owning module's public API, following [ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md). There are no cross-schema foreign keys to peer modules. Foreign keys to shared masters are allowed.

## 10. How industries plug in

### 10.1 Packs: configuration, no code

| Pack content | Apparel | Paints | Food | Electronics |
| --- | --- | --- | --- | --- |
| Variant axes | colour, size (size scales) | pack size, colour base | grade | revision |
| Lot attributes | shade, width, GSM, shrinkage %, supplier dye lot | viscosity, density, ΔE, solids %, VOC | batch, harvest date, origin | date code |
| HU types | roll, cone, bale, bundle, carton, prepack template | can, drum, IBC, pallet | crate, tray, pallet | reel, tray |
| Conversions | metres per roll, cones per kg | density per lot (tier 3) | catch weight | — |
| Reason codes | fabric relaxation, shade rejection, cutting loss | awaiting QC, out of spec | condemned, downgraded | ESD fail |
| Allocation defaults | shade-consistent, FIFO | FEFO, batch-consistent | FEFO | FIFO by date code |
| Movement sub-types | issue to cutting, bundle transfer, embellishment send | fill from bulk, tint | grading | kitting |
| Barcode formats | roll and bundle ticket templates | GS1 with batch and expiry | crate labels | GS1 with serial |

A pack is validated by zod schemas owned by the core modules, loaded through the configuration lifecycle (technical plan D38), and versioned. Upgrading a tenant's pack is an explicit operation with a preview.

**A pack may not contain code or schema changes.** Decision logic that varies per industry or client goes in decision tables evaluated by `platform/rules`.

### 10.2 Edition modules: code on top of the core

Industry *processes* (not industry *data*) are code. They live in the edition, call the inventory core only through its public `index.ts`, and post only through its commands:

| Edition | Modules |
| --- | --- |
| Apparel | Cutting (marker, lay, dockets, bundle generation), sewing (line plans, bundle routes), tracking (operation scans, embellishment out and back), packing (prepacks, carton build) |
| Paints (later) | Tinting. Recipes with co-products and by-products, production orders and batch release are core production ([ADR-0039](decisions/0039-production-orders.md)) |

**The exit test for this design (milestone M5).** The paints pack and the paints acceptance suite pass with **no change to core code** other than bug fixes.

## 11. Correctness strategy

### Invariants

Checked by tests and by a nightly production job:

| ID | Invariant |
| --- | --- |
| I1 | Conservation: per item and variant, the sum of all movement lines over all keys is zero. |
| I2 | For every key, the balance equals the sum of its ledger lines (stripes summed). |
| I3 | No balance is below zero where policy says `block`. |
| I4 | Hard reservations never exceed `available` balance at their keys. |
| I5 | A reversal and its original net to zero, per key. |
| I6 | Replaying any command with the same `commandId` leaves the state unchanged. |
| I7 | A user of tenant A can never read or change tenant B's rows (two-tenant isolation suite). |
| I8 | Converting to the base unit and back is equal within the item's rounding precision. |

### Test layers

1. **Unit and property tests.** fast-check covers conversions, rounding, the allocation strategies and the state machines (lot status, HU state, reservation lifecycle).
2. **Deterministic simulation.** A seeded model factory runs concurrent receivers, pickers, counters and offline scanners that replay late, duplicate and out-of-order commands. It injects faults: a connection dropped mid-commit, duplicate delivery, clock skew. Invariants I1–I6 are checked after every step. CI runs a fixed seed set; a nightly job runs thousands of seeds. A failing seed reproduces exactly.
3. **Integration tests** on PostgreSQL 18 (the native database), including RLS and the two-tenant suite.
4. **Industry acceptance suites.** These are golden datasets loaded through the import toolkit: an apparel factory (rolls, bundles, cartons, subcontracted embroidery), a paint plant (density, drums, FEFO, QC release) and a food processor (catch weight). Each runs end-to-end scenarios.
5. **Load tests.** k6 scripts against the API, checked against §4.2 before every release.
6. **Mutation testing** on the posting engine, with Stryker, at milestone M3.

### In production

- A nightly reconciliation recomputes I1 and I2 for keys changed that day, and the valuation-to-general-ledger totals. Any difference raises an alert with the affected keys.
- A `rebuild-balances` operation can recompute any branch's balances from the ledger.

## 12. Observability and operations

- **Metrics:** posting latency by command type, lines per second, `insufficient_stock` and `version_conflict` rates, idempotent replay rate, outbox lag, reservation expiries, hot-key contention, reconciliation drift (expected 0).
- **Logs and traces:** every log line and span carries `commandId`, correlation ID, tenant, branch and device ID. Logs are pino with the platform redaction list; traces are OpenTelemetry.
- **Runbooks:**
  - reverse a wrong posting;
  - rebuild balances for a branch;
  - replay the outbox from a point (events older than the days kept are deleted, #1337);
  - close a period;
  - add ledger partitions ahead;
  - investigate a drift alert.

### 12.1 Service level objectives

Inventory owns these journeys from [operating model §4.1](operating-model.md#41-service-level-objectives-slos-per-user-journey). The window is 28 days.

| Journey | Target |
| --- | --- |
| Stock movement posted | 99.9% succeed; 95% within 150 ms |
| GRN of up to 500 lines posted | 99% within 2 s |
| Scan reaches the server once the device is online | 99.5% within 2 minutes |
| Stock correctness (I1, I2) | Zero drift. Any drift is a Sev2 incident, not budget spent |

**Static stability.** The floor keeps scanning when the API is unreachable. The device queues commands, and bundle and carton IDs come from ranges leased to the device in advance. Inventory accepts the queued commands later, without duplicates (§8 step 2). They arrive in order per device: each command carries `deviceId` and a per-device `sequence`, and a gap is refused so the device resends from it ([ADR-0008](decisions/0008-idempotent-commands.md) point 6).

## 13. Security

- Forced row-level security on every table. The application role has no `UPDATE` or `DELETE` on the ledger, the snapshots or the valuation entries.
- **Permissions** follow `module.screen.action` (technical plan D9), for example `inventory.movement.post`, `inventory.adjustment.approve`, `inventory.status.release`.
- **Separation of duties:** a counter cannot approve their own variance, and the person who places a quality hold is not the person who releases it, where the pack requires that.
- Every movement records the user, the device, the reason (where required) and the source document.
- Scanned input is validated by type and length before it reaches domain code (§6.17).

### 13.1 Threat model (STRIDE)

| Threat | Example in inventory | Control |
| --- | --- | --- |
| Spoofing | Someone posts scans as another worker on a shared tablet; a stolen device keeps syncing | Badge plus PIN per shift; device registration per tenant; tokens in secure storage; a device can be revoked so its queue is refused |
| Tampering | Editing ledger rows to hide a loss; a forged barcode that resolves to another tenant's handling unit | No `UPDATE` or `DELETE` grant on the ledger, plus a rejecting trigger; the resolver only looks up codes within the session's tenant under row-level security; typed validators |
| Repudiation | "I never moved that pallet" | Every line records user, device, `commandId`, time and reason; audit is append-only |
| Information disclosure | One tenant or branch reads another's stock | Forced row-level security plus the two-tenant suite; branch write scope checked on every command; no personal data in events |
| Denial of service | A device replays a huge queue; a tenant floods posting at shift start | Per-tenant rate limits; a maximum batch size per sync request; per-device sequence numbers, so replay is ordered and a device can't jump ahead (ADR-0008); statement and lock timeouts |
| Elevation of privilege | A counter approves their own variance; a floor user posts an adjustment | Permissions per action (`inventory.adjustment.approve`); separation of duties checked on the server; adjustments need a reason code |

## 14. Delivery milestones

Each milestone ends with a demo and its exit criteria checked in CI.

| Milestone | Scope | Exit criteria |
| --- | --- | --- |
| **M0 Spike** (de-risk) | Stock-key interning and conditional updates under RLS at the §4.2 rates; striped balances; partitioned ledger with RLS; idempotent replay from an Expo prototype | §4.2 targets met on reference hardware, or the targets are revised by ADR |
| **M1 Ledger core** | Items and tracking policy, locations, statuses, owner, movement-type registry; receipt, put-away, transfer, issue, ship, adjust, scrap, reverse, opening balance; balances; on-hand and ledger queries; outbox events | I1–I3 and I5–I7 pass in simulation; the two-tenant suite passes |
| **M2 Tracking** | Lots and typed attributes, serials, handling units, genealogy, barcode resolver; mobile receive, put-away, transfer and move-HU flows | Apparel roll and bundle scenarios and paint drum scenarios pass |
| **M3 Demand** | Reservations, allocation strategies, picking, counting, quality hold and release, subcontracting, branch transfers | I4 passes in simulation; mutation score on the posting engine ≥ 80% |
| **M4 Value and history** | Cost layers (FIFO and moving average), valuation entries through the outbox, snapshots and as-of queries, reporting read models | Nightly general-ledger reconciliation is clean on the golden datasets |
| **M5 Second industry** | Paints pack and acceptance suite | Passes with **no core code change** except bug fixes |

### 14.1 Rollout

- Inventory flows ship behind per-tenant flags. They go to ring 0 (internal and demo tenants), then ring 1 (the pilot factory) ([ADR-0009](decisions/0009-progressive-delivery.md)).
- The pilot needs a passed readiness review ([operating model §4.3](operating-model.md#43-readiness-reviews)). It also needs the golden apparel dataset loaded, a physical count at cutover, and the opening balances posted with `opening_balance`.
- **Rollback.** Turn the flag off. Postings already made stay valid in the ledger, because they are ordinary movements. Wrong ones are reversed, never deleted.

## 15. Alternatives considered

| Option | Why not |
| --- | --- |
| Keep mutable balances | Can't reproduce history, reconcile or audit. That is the root cause of failure modes 1, 2 and 11. |
| Full event sourcing, balances projected asynchronously | Available-to-promise and "don't go negative" need the balance in the same transaction as the movement. Async projections make that a distributed problem. We keep the ledger as the record (event-sourcing's benefit) with a synchronous projection. Established ERPs (a stock ledger entry plus a bin, or inventory transactions plus on-hand) take the same path. |
| A separate inventory microservice | The documents that create stock (GRN, work order, shipment) must commit in one transaction with the stock. That is failure mode 3. The modular monolith gives us module boundaries and still lets a GRN and its stock commit together. |
| Store size and colour in the item code (one item per SKU) | Breaks matrix entry, size-level reporting and pack-wide rules (pitfall seen in many apparel systems). |
| Lot attributes in `jsonb` | JSON numbers become JS floats, and indexed range queries are awkward. Typed attribute values are exact and indexable. |
| Status as a location (a "QC" bin) | Mixes where stock is with whether it may be used. A quarantined pallet in bin A-01 is common. |
| A dedicated ledger database (for example TigerBeetle) | Excellent for double-entry accounting at very high rates, but it adds a second datastore, its own RLS and backup story and cross-store transactions. PostgreSQL meets the §4.2 targets (to be proven in M0). If M0 fails, revisit by ADR. |
| Locks held outside the database for allocation | Lock expiry under load can admit two writers. Conditional updates in the same transaction are simpler and exact. |

## 16. Risks and open questions

| Risk or question | Mitigation or owner |
| --- | --- |
| Hot WIP keys on busy sewing lines exceed the write budget | Striped balances (§6.13). M0 measures it. Fallback: aggregate WIP per bundle HU instead of per location. |
| The §4.2 volumes are assumptions | Confirm against pilot client data in M0. Owner: CTO office. |
| Offline devices hold commands for hours, and the stock they assumed may have moved | Commands are validated at sync. A rejected command is kept on the device with the structured error for a supervisor to resolve. It is never merged silently. |
| Is valuation needed for the first apparel go-live? | Product decision. M4 can move earlier if finance integration is in scope. |
| Which second industry, and is there a design partner? | Paints is assumed here. Owner: product. |
| Backdating policy per tenant (how far back, who may) | Settings plus period locks. Owner: product and finance. |

## 17. References

Stated from general industry knowledge, and to be checked before the design is approved:

- apparel ERP behaviour, and paint and coatings ERP practice (density-based weight and volume conversion, tinting, shelf life, FEFO)
- how established ERPs model stock types, inventory statuses and dimensions, and the stock ledger and bin
- process manufacturing (formulas, potency, catch weight)
- GS1 application identifiers

Internal sources:

- the [technical plan](technical-plan.md) (D6, D9, D14, D24, D35, D38, D39), [ADR-0014](decisions/0014-quantity-and-money.md) and [ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md)
- the engineering guides' "starter standards for the new manufacturing and warehouse repo"
