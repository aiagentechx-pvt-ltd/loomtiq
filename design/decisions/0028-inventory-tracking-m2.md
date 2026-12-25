# ADR-0028: Inventory tracking for M2: lots, attributes, handling units, genealogy, serials and scanning

|           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | Accepted by the CTO office, 5 Dec 2026; **amended 7 Dec 2026 (accepted by the CTO office): one identity, barcode, QR or RFID by configuration, and supplier code aliases (see Amendment)**; **amended 25 Dec 2026 (accepted by the owner and the CTO office with [ADR-0039](0039-production-orders.md)): genealogy by production order lands with the core production module (see Amendment, 25 Dec 2026)**. Proposed 3 Dec 2026, decided by the product owner from the research in the [inventory product scope](../inventory-product-scope.md). D3, D9, D10 and D11 were revised later the same day, when the scope was widened to more industries |
| Builds on | [ADR-0004](0004-inventory-core.md) (inventory core), [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) §4 (attributes: handling unit first, source, history), [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (checked IDs between modules), [ADR-0024](0024-pack-format-and-loading.md) (packs version 0), [ADR-0027](0027-item-master-in-master-data.md) (item copies in inventory)                                                                                                                                                                                                                                            |
| Changes   | [inventory-design.md](../inventory-design.md) §6.1, §6.5, §6.7, §6.17 and §9, as each decision says. The planner edits the design and the M2 tasks once this is accepted                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Unblocks  | Every task in [inventory M2](../tasks/inventory-m2/README.md) from INV-M2-T02 on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## Context

Milestone M2 adds the tracking dimensions to the M1 ledger: lots with typed attributes, handling units (roll, bundle, carton, drum, pallet), genealogy from production, and barcode scanning. The design also puts serials in M2; D10 takes them out. The accepted design describes all of these, but it was written before three later decisions, and it conflicts with them in places:

- **ADR-0024** loads packs at start, for the whole deployment, and gives modules their data through a port. Packs aren't stored in the database. The design's §9 lists `attribute_definition` and `hu_type` as pack-loaded **tables**, which needs exactly the per-tenant pack storage ADR-0024 left out.
- **ADR-0027** moved the item master to `core/master-data`. Inventory keeps read-only copies, and only `item_variant_copy` carries a GTIN.
- **ADR-0011 §4** puts per-roll values on the handling unit, not the lot, but §9 still lists separate `lot_attribute` and `hu_attribute` tables.

The design also leaves open some details that change the schema: handling-unit state, whether a handling unit may split across places, how nesting is recorded, and whether genealogy links lots or movement lines. These need deciding before any M2 table is written, because a merged migration is never edited (rule 7).

**How each decision was tested.** loomtiq is a product for many industries, and no client supplies its requirements. Each decision was checked against the industries and operating models in the product scope (§2 and §3): apparel, paints and brewing; fabric mills, medicines and food; and distribution with sales-channel and floor-system connectors. Where they differ, the difference is pack data, never a constant in code.

The check ran twice. The second pass, over the seven industries added on 3 Dec, changed two things that a migration would have fixed for good: what identifies a lot (D3), and how serial numbers are tracked (D9, D10). Nothing else in D1 to D12 changed.

## Decision

### D1. Attribute definitions and handling-unit types come from the pack, not tables

**Amends** §6.5 ("`attribute_definition` comes from the pack") and §9 (the `attribute_definition` and `hu_type` tables).

- Two pack topics, `inventory/attribute-definitions.json` and `inventory/handling-unit-types.json`. Inventory's zod schemas validate them, and the host gives them to inventory through a port (ADR-0024 §5).
- Attribute rows store the `attribute_code` text and its value type. There are no definition or type tables in pack version 0.
- **Rejected:** tables loaded from packs, as §9 says. That needs per-tenant pack storage, which ADR-0024 leaves out of version 0.

### D2. One typed attribute table for lots and handling units

**Amends** §6.5 (`lot_attribute`) and §9 (`lot_attribute`, `hu_attribute`).

- One append-only `attribute_value` table, as §6.7 says ("the same typed attribute table").
- Each row has exactly one of `lot_id` and `handling_unit_id`, enforced by a check constraint.
- Typed columns: `value_text`, `value_decimal NUMERIC(20,6)`, `value_unit`, `value_date`, `value_bool`. Never `jsonb` (§6.5, rule 3).
- Each row records its source (supplier or measured) and a reason.
- **The current value** is the latest row per subject, code and source. Where both sources exist, the measured value wins (ADR-0011 §4). History is the earlier rows; nothing is updated.
- **Rejected:** two tables, `lot_attribute` and `hu_attribute`, as §9 lists: the same columns, indexes and queries twice.

### D3. Lots

**Amends** §6.5 (what identifies a lot; lot fields and status).

- A lot is tenant-owned and belongs to one item.
- **Its code is unique per tenant and item.** That is what a label and a scan give: the item and the batch.
- **The origin party is a field, not part of the identity.** It is who made or numbered the lot: a mill, a manufacturer, a customer who supplies material. It is not always who sold the lot to us, and a lot we make has none. Who delivered a lot is read from its receipts.
- Other fields:
  - the origin's own lot code, where ours differs (a medicine maker gives each delivery its own code and keeps the supplier's batch number beside it);
  - manufacture, expiry and retest dates, each a `date`.
- The origin party is a checked ID (ADR-0016).
- **A receipt that names an existing lot joins it.** Where the receipt states the origin or a date, it must agree with the lot's. A difference is refused, naming the field.
  - So one manufacturer's batch bought from three suppliers is one lot, and a recall or a first-expired pick sees all of it.
  - And two mills' lots with the same code can't merge unnoticed. The second gets a code of its own, and keeps the mill's code as the origin's.
- **Inventory can't tell a reused code from a second delivery.** A dye house that numbers each order's lots from 1 sends the same origin and the same code for a different lot. The receiving flow must then give each delivery a code of its own, as a medicine maker does. That rule belongs to the caller and is pack data (product scope, gap G22).
- **One "do not use after" date.** A best-before date is stored as the expiry date, and the pack supplies the word a person reads. Other dates an industry needs (ready from, sell by) are date attributes from the pack (D1).
- **No lot status in M2.** Quality uses the stock status that M1 already has. Holding a whole lot at once, for a recall, is planned with holds in M3.
- **Rejected:**
  - Branch-owned lots. One supplier lot received at two branches would be two lots, and a trace across branches would break.
  - A code unique per supplier, as §6.5 says and as this ADR first proposed. A distributor buys one manufacturer's batch from several suppliers. It would become several lots, and a recall would see only part of it. Established ERPs identify a batch by its item and code, so under an ERP (model D) one batch could not be mapped to one lot.

### D4. Handling units have no stored state in M2

**Amends** §6.7 (the open, closed and consumed states).

- A handling unit is tenant-owned. Its code is unique per tenant: an SSCC, or the company's own label.
- It has a `type_key` from the pack and a `parent_handling_unit_id`.
- **No stored state.** "Empty" is read from its contents' balances.
- **An empty unit keeps its code and can be filled again:** a keg, a tote, a returned pallet.
- **Rejected:** a stored state, updated in every posting. Each posting would need a second write and a rule to keep it right, and nothing in M2 reads "closed".

### D5. A handling unit never splits across places

**Amends** §6.7, which doesn't say.

- Put-away, transfer, issue to production and return from production refuse a stock key that has a handling unit, with the new refusal code `handling_unit_move_required`. The user moves the whole unit (D6), or unpacks first (D7).
- Sinks (consumption, ship, scrap, adjustment) and status change may take from a handling-unit key where it is.
- Picking (M3) is its own movement type. It may take stock out of a unit and move it in one step.
- **Rejected:** partial moves that drop the unit from the moved part. A roll's label would stay on a part-roll, and its measured attributes would describe stock that is somewhere else.

### D6. Containers inside containers

**Amends** §6.7 ("parent HU"; "moving an HU posts one line per content key").

**What may hold what is pack data.**

- Each handling-unit type lists the types it may contain (`mayContain`) and how many stock lines it holds directly (`maxContentKeys`).
- There is no depth constant in the contract. The pack check refuses a cycle and a chain longer than 5 types. The longest chain in the product scope is 3: inner pack, case, pallet.

**Nesting.**

- A nest command sets a unit's parent. It is an audited update, not a movement, because no stock changes place.
- Everything in a unit, nested units included, is in one place. A nest is refused when the two units hold stock in different places. A unit that holds nothing has no place, so it may be nested anywhere.
- A receipt, an opening balance and a production output may name a new unit's parent, so a labelled pallet of cartons is received in one posting.

**Moving.**

- Moving a unit moves the contents of every unit nested in it, in one movement.
- Moving a unit that sits inside another takes it out of its parent in the same posting. Carrying a carton off a pallet is one step on the floor, so it is one step here.

**Size.**

- One unit, with everything nested in it, holds at most `linesMax` (500) stock lines. This is checked **whenever a posting would add a stock line to a unit, and whenever a unit is nested**, with the new refusal code `handling_unit_full`, naming the unit, the count and the limit.
- A receipt, a pack and a production output can each add a line. So can a status change of part of a line, and a reversal that puts stock back.
- So moving a unit is never refused for its size.
- Raising the limit needs a set-based posting path (product scope, gap G2), not a model change.

**Rejected:**

- Nesting as a movement: ledger rows where no quantity changes, which the double-entry invariants don't describe.
- A fixed nesting depth of 3 in the contract: the depth differs by industry.
- Refusing a move that needs more than 500 lines: the user would learn it at the worst moment, with the pallet already on the forks.
- Keeping the place on the outermost unit only, as established warehouse products do to move a pallet in constant time: stock would then have two records of where it is, the ledger and the unit, against goal G1 and ADR-0004.

### D7. Pack and unpack are movement types, and are reversible

**Amends** §6.11, which lists them; they are now registered.

- Register `pack` and `unpack` in `coreMovementTypes`. The place and the status stay the same, and the handling unit changes.
- Stock is packed into a new unit or an existing one.
- **Both are reversible,** like a transfer. A wrong pack is corrected by reversing it, and the ledger then shows a correction, not two unrelated movements. If the stock has moved on since, the reversal is refused for lack of stock, as any reversal is.
- **Rejected:** pack as a kind of transfer. A transfer changes place, so its movement-type rule (`location: 'changed'`) would be false.

### D8. Genealogy: exact where it is known, derived where it is not

**Amends** §6.5 (`lot_link`) and §9.

Genealogy has three levels of precision.

| Level               | When                                                                                                                             | How it is kept                                                                                                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Exact               | The report says which consumed lines made a produced line (`madeFrom`): roll → bundle, drum → cans                               | A row in the branch-owned, append-only `genealogy_link`: consumed line → produced line                                              |
| By report           | One report with consumed and produced lines and no `madeFrom`: a blend, a kit                                                    | **Not stored.** A trace reads the movement: each of its consumed lines is an input of each of its produced lines                    |
| By production order | Consumption and output are posted in separate reports that name the same source document: a floor system, a brew that takes days | **Not stored.** A trace follows the source document. Built with the first floor-system connector (gap G3); it needs no table change |

- The stock keys on the lines give the lot, handling unit and serial. A link carries no quantity; the lines do.
- A trace that starts from a handling unit starts from what it holds now, because a unit is filled again (D4).
- **Rejected:**
  - `lot_link` as designed, lot to lot only. The roll-to-bundle trace is lost, because one dye lot spans many rolls.
  - Storing a link for every pair when `madeFrom` is left out. One 500-line report could write 62,500 rows that say nothing the movement doesn't already say.

### D9. Tracking policy, version 1

**Amends** §6.1 ("chosen from templates the pack provides"; "versioned") and §9 ("effective-dated").

- Flags on the policy row: `lot_tracked`, `expiry_required` (allowed only with a lot) and `handling_unit_tracked`.
- **No serial flag in M2.** Serial tracking will be a mode, not a flag (D10).
- A change that would strand stock is refused, as §6.1 says.
- "Versioned" means the row version plus the audit trail. There is **no effective dating in M2**.
- **Rejected:** templates from the pack, stored as a key. Changing a template would change many items' policies without an audited change per item. Templates come later, as a screen convenience.

### D10. Serials are not in M2, and will be a mode

**Amends** §6.6 (one way of tracking becomes two).

- **M2 has no serial table, no serial flag on the policy and no serial field in a contract.** The stock key keeps the `serial_id` column it has had since M1. It stays null.
- §6.6 describes one way: each unit is its own stock line, which holds 0 or 1. That fits machines and devices.
- A second way is needed: the number is recorded on the lines of a receipt or a dispatch, and the stock stays by lot and quantity. That fits serialised medicine packs and electronics in distribution, where one pallet holds thousands of numbered packs. One stock line for each would turn every pallet move into thousands of lines.
- So the policy will hold a **serial mode**, not a yes-or-no flag. Established products offer both ways, and fix the choice once the item has transactions.
- The mode, the table and the posting rules get their own ADR when an edition needs serial numbers (D12; product scope, gap G13).
- **Rejected:** keeping a `serial_tracked` flag and a `serialNumber` field in the M2 contracts, "so no contract changes later". The flag would have to be replaced by the mode. A field added later is an addition, which a contract version allows ([ADR-0007](0007-versioning-and-release.md)).

### D11. Scanning

**Amends** §6.17 (the resolver and GTIN source).

- The GS1 parser is a pure function in `core/inventory/domain`. It follows the GS1 General Specifications: an identifier in the fixed-length table has that length, and any other identifier runs to the separator.
- **Any well-formed label is read.** An identifier the parser doesn't use is returned as it is, never an error.
- It uses: (00) SSCC, (01) GTIN, (02) content GTIN with (37) count, (10) batch, (11) production date, (15) best before, (17) expiry and (21) serial. (17) wins over (15) when a label has both (D3).
- In (15) and (17), a day of `00` means the last day of that month, as the specifications say. Regulated healthcare labels may no longer use it, but older stock and other goods do.
- The resolver is an inventory read, scoped by row-level security. The GTIN comes from `item_variant_copy.gtin`, since `item_copy` has none.
- **Rejected:** a new `platform/barcode` package. That needs the generator, a new project and its own ADR, and only inventory reads barcodes in M2.

### D12. Not in M2, and where each lands

| Left out                                                                     | Lands                                                                                        |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Pack tiers per item, and a GTIN for each tier (§6.4, D11)                    | The first task after M2 (gap G17)                                                            |
| Conversion by lot (density, strength) and a second real quantity (§6.4)      | After M2, following the pack tiers (gap G9)                                                  |
| Leased code ranges and server-side numbering of unit codes (§6.17, ADR-0005) | The floor lane                                                                               |
| Lot status, to hold a whole lot at once (§6.5)                               | M3, with holds (gap G14)                                                                     |
| Shelf-life rules: the least life left at receipt and at dispatch (§6.1)      | M3, with allocation and holds (gap G16)                                                      |
| Store classes (ADR-0011 §5)                                                  | M3                                                                                           |
| Genealogy by production order (D8)                                           | The first floor-system connector (gap G3)                                                    |
| Events for a new lot, a new unit and a nest (design §7)                      | M2's first event task (gap G20)                                                              |
| Returnable containers with deposits                                          | Their own ADR after M3 (gap G7)                                                              |
| Serials, in either mode (D10)                                                | Their own ADR when an edition needs them (gap G13). Apparel and paints, the first two, don't |
| More than 500 stock lines in one unit (D6)                                   | A set-based posting path (gap G2)                                                            |

## Consequences

- **Schema:** M2 adds the tables `lot`, `attribute_value`, `handling_unit` and `genealogy_link`, each with forced row-level security and in the two-tenant isolation suite (rule 1). There is no `serial` table and no serial flag (D10). M2 adds no definition or type tables.
- **Packs:** the apparel pack gains two topics (PACK-T02). Paints gets a minimal pack, and the M2 acceptance suite gains a distribution scenario (product scope §6). The unit table needs more units first (gap G10).
- **Contracts,** each approved in its task (INV-M2-T02, INV-M2-T03):
  - the refusal codes `handling_unit_move_required` and `handling_unit_full`;
  - the movement types `pack` and `unpack`;
  - `madeFrom` on a produced line, and a parent on a new handling unit;
  - the origin party and the origin's lot code on a new lot, and a refusal when a receipt disagrees with the lot it joins (D3);
  - no serial field (D10).
- **Tasks that change from the 3 Dec plan:**
  - INV-M2-T02 and INV-M2-T07: no serial field and no serial flag. INV-M2-T17 leaves M2;
  - INV-M2-T03: no `nestingDepthMax`;
  - INV-M2-T05: `mayContain` instead of a yes-or-no flag;
  - INV-M2-T06: the wider parser, and the `00` day;
  - INV-M2-T08 and T09: a lot is unique per item, has an origin party, and is joined only by a receipt that agrees with it (D3);
  - INV-M2-T11, T13 and T14: the size check when a unit is filled, and taking a unit out of its parent when it moves alone;
  - INV-M2-T16 and T19: links are stored only for `madeFrom`;
  - INV-M2-T20: a scanned batch is matched against the lot's code and the origin's code, so it may find more than one lot.
- **Floor work:** placement refuses handling-unit stock (D5) from the first handling-unit task, so the floor flows must offer "move handling unit".
- **Later:** effective-dated policies, lot status and handling-unit state can each be added as new columns or rows. None of them needs a merged migration to change.

## Alternatives considered

Each decision lists what it rejected. Two broader options were also rejected:

| Option                                                                                                            | Why not                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Build the design exactly as written (§9 tables for definitions and types, `lot_link`, stored handling-unit state) | It conflicts with ADR-0024 (no per-tenant pack storage) and loses the roll-to-bundle trace                                       |
| Store attributes as `jsonb`                                                                                       | JSON numbers parse to floating point in JavaScript (rule 3), and allocation needs indexed range queries on decimal values (§6.5) |

## Amendment, 7 Dec 2026: one identity, barcode, QR or RFID by configuration, and supplier code aliases

Status: **Accepted by the CTO office, 7 Dec 2026.** The owner directed on 6 Dec 2026 that loomtiq must support barcode, QR or RFID, chosen per client by their specification and their capital budget. Planned as work after the demo. It builds on D4 (a handling-unit code is unique per tenant), D11 (scanning), the owner's approval on 6 Dec 2026 that loomtiq makes the package code from a number series (ADD-34, ADD-35), [ADR-0012](0012-integration-framework.md) (connectors) and [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (checked IDs). The amendment is numbered A1 to A6 so it does not clash with D1 to D12 above.

**Context.**

- A scan today reads a GS1 label (D11). The label's carrier, a Code 128 barcode, is assumed, and only handling units and lots are named as scanned things.
- ERP practice:
  - A client chooses the carrier by what it can afford and what its goods need: printed barcode first, QR where more data fits a small label, RFID where tags are read in bulk at a dock door.
  - A supplier's own code, a GS1 SSCC and an RFID tag number all point at the same pallet or roll. The ERP keeps them as aliases of one internal identity.
- Rules that bind the choice:
  - rule 2: one write path;
  - rule 6: modules meet only through `index.ts`;
  - rule 7: history never changes;
  - rule 8: nothing about a country, an industry or a client in core.

**Decision.**

**A1. One identity, several carriers.** Amends D4 and D11.

- Every tracked thing has one loomtiq code, unique per tenant: package, roll, carton and pallet (handling units), lot and location. **Clarified by the CTO office, 16 Dec 2026:** a lot's code is unique per tenant and item, as D3 says; the other codes stay unique per tenant.
- Barcode (Code 128, GS1-128), QR (including GS1 Digital Link) and RFID (EPC) are only carriers of that code.
- Core logic never depends on the carrier.

**A2. The carriers are configuration.**

- A tenant setting, which a branch may override, says which carriers are on: barcode (the default), QR and RFID.
- Labels print the symbols that are on.
- Turning on QR or RFID later needs no data change.

**A3. Aliases.** Amends D11 (the resolver).

- One identifier table maps external codes to our identity. Each row holds:
  - the entity kind and the entity id;
  - the identifier kind: `supplier_barcode`, `supplier_qr`, `sscc` or `rfid_epc`;
  - the value;
  - for supplier codes, the supplier.
- Uniqueness:
  - an SSCC is unique per tenant, because it is globally unique;
  - an EPC is unique per tenant;
  - a supplier code is unique per supplier.
- A scan resolves through one lookup, whatever was scanned.

**A4. RFID encoding.**

- Where the tenant has a GS1 company prefix (configuration), handling units encode SSCC-96.
- Otherwise they use a private EPC scheme that carries our code.
- The label printer's RFID encoder writes the tag while it prints.

**A5. Devices come through connectors.** Follows ADR-0012.

- RFID encoders, dock-door readers and handheld scanners connect through the connector layer, one adapter per device family.
- Core sees only "identifier X was read at place Y at instant T".

**A6. An identifier is never reused or reassigned (rule 7).**

- A replaced label adds an alias and retires the old one, with a reason.

**Rejected.**

- Carrier-specific codes, one per barcode, QR and tag: the same pallet would have three identities, and every report would need to join them.
- A carrier setting stored in a pack: it differs per client and per branch, and a pack is shared by every tenant of an edition (rule 8).

**For the demo.** Labels print our code as Code 128 and QR (`bwip-js` draws both). Nothing else here is needed for the demo.

**Consequences.**

- **New table** for identifiers, append-only for retirement. It gets `tenant_id`, forced row-level security and a place in the two-tenant isolation suite (rule 1).
- **New settings** for the enabled carriers and the GS1 company prefix.
- **Labels:** templates gain QR and the carrier options.
- **Tasks after the demo,** each its own issue and contract:
  - the contract;
  - the table and the alias commands;
  - the scan resolution read;
  - the carrier settings;
  - the label template options;
  - RFID encoding;
  - the first device adapter.
- D1 to D12 above are unchanged.

## Amendment, 25 Dec 2026: genealogy by production order lands with core production

Status: **Accepted by the owner and the CTO office, 25 Dec 2026**, with [ADR-0039](0039-production-orders.md).

The D12 row "Genealogy by production order (D8)", and the matching entry in D8's table, now land with the core production module (ADR-0039 D6), not with the first floor-system connector. The trace still follows the source document and needs no table change. D1 to D12 are otherwise unchanged.
