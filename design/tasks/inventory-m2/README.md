# Inventory M2: tracking (lots, attributes, handling units, genealogy, serials, scanning)

Drafted by Claude Code (planner), 3 Dec 2026, for tech-lead review. **Status: draft.** Nothing is ready until the CTO office accepts ADR-0028. **The questions in §5 were decided by the product owner on 3 Dec 2026** ([inventory product scope §6](../../inventory-product-scope.md#6-decisions-taken-by-the-product-owner-3-dec-2026)): loomtiq is a product, and no client answers them. ADR-0028 was revised the same day, so the tasks named in §5a must be updated before they become issues.

[Inventory design §14](../../inventory-design.md#14-delivery-milestones) sets M2's scope: "Lots and typed attributes, serials, handling units, genealogy, barcode resolver; mobile receive, put-away, transfer and move-HU flows." The exit criterion: "Apparel roll and bundle scenarios and paint drum scenarios pass."

## 1. Where M2 stands (checked 3 Dec 2026)

| Piece | What exists | What is missing |
| --- | --- | --- |
| Stock key | `lot_id`, `serial_id`, `handling_unit_id` columns, nullable, part of `stock_key_identity_uk` (NULLS NOT DISTINCT), no foreign keys (`infra/schema.ts`) | Foreign keys to the new tables |
| Moves keep the tracking | `dimensionsWithLocation` in `application/move-stock.ts` copies lot, serial and handling unit onto the to key. Placement, sinks and status change already carry them | A rule that a handling unit never splits across places |
| Tables | none of these | `lot`, attribute values, `handling_unit`, `serial`, genealogy links |
| Tracking policy | `tracking_policy.inspection_required` only (`setInspectionRequiredCommand`) | Lot, expiry, handling-unit and serial flags, and the rule that refuses a change which would strand stock (design §6.1) |
| Receipt contract | `receiveLineSchema` has `lot {code, attributes}` and `handlingUnit {code \| null, typeKey, attributes}`. `post-receipt.ts` refuses both with `not_supported_yet` | Supplier, lot dates, serial |
| Opening balance and production output contracts | no lot or handling-unit fields | Lot, handling unit, serial and `madeFrom` (genealogy) |
| Handling-unit commands | none | Pack, unpack, move a handling unit, nest one handling unit in another |
| Reads | `stockLineSchema` already has `lot` and `handlingUnit` (with attributes) and `variant`. `read-stock.ts` hard-codes all three to `null` | Filling them in; a handling-unit view; trace backward and forward; resolving a scan |
| `not_supported_yet` | Raised in inventory only by `post-receipt.ts` (lot or handling unit) and `post-opening.ts` (`unitCost`). Purchasing and quality use it for variants, received units and photos | Its message says "Lots, handling units and variants"; it becomes neutral in INV-M2-T02 |
| Packs | `packs/industry/apparel` holds only `inventory/stock-states.json`. `tools/packs/check-packs.mjs` validates every topic in `inventoryPackTopics`. The host loads only the apparel pack (`pack-source.ts`) | Attribute-definition and handling-unit-type topics; a paints pack (M2-Q2) |
| Numbering | `allocate` and `allocateBlock` in `platform/numbering` (`SeriesKey` needs `companyId`) | Leased ranges (ADR-0005); a numbering port for handling-unit codes (M2-Q7) |
| Barcode | nothing | A GS1 application-identifier parser and the resolver query |
| Floor app | **does not exist.** No `products/loomtiq/apps/mobile`, no `platform/mobile-kit`, no `runtime:mobile` lint tag. Floor tasks F01–F10 have not started | Everything (M2-Q4) |
| Decisions | The model is accepted (design D12, ADR-0004, ADR-0011) | ADR-0028 for the details in §1a |

**1a. Why there is an ADR first.** Design §9 lists `attribute_definition` and `hu_type` as tables loaded from packs. ADR-0024 says packs (version 0) are JSON that the host gives to a module through a port, and it rejects storing packs in the database. That choice decides whether an attribute row stores an id or a code, so it gates every schema task. ADR-0028 also settles:
- genealogy that covers handling units, not only lots;
- handling units never splitting across places;
- nesting;
- tracking-policy flags;
- where the GS1 parser lives.

**1b. Found while checking, outside M2.** Items 1 (posting check) and 2 are planned in the M1 close-out as [INV-T35a and INV-T35](../inventory-m1-closeout/README.md); item 3 stays open:
1. ~~**Variants are not checked by inventory.**~~ **Fixed on 3 Dec 2026** by INV-T35 and its fix-up: receipt, opening balance and production output refuse a variant of another item with a field error. The reads part stays in INV-M2-T18.
2. **The ledger read drops source documents that have no id.** `read-ledger.ts` `sourceDocumentOf` returns `null` when `source_document_id` is null, so a cut order sent as a code only (`id: null`) disappears from the ledger. `ledgerRowSchema.sourceDocument.id` is not nullable either. The same function hard-codes `reversalOf: null`.
3. **Item-tier conversions are not wired.** `baseQuantityOf` passes `conversions: []`.

## 2. The tasks

The size counts source lines only, not tests. **Stop rule: past 560 lines, stop and tell the planner** (300 for contract tasks).

| Task | What | Module | Size | Depends on | Owner decision first |
| --- | --- | --- | --- | --- | --- |
| INV-M2-T01 | ADR-0028 draft: tracking details for M2 | `design/decisions` | S | — | It is the decision |
| INV-M2-T02 | Contract: lots, tracking dimensions, attribute values | `core/contracts` | M | INV-M2-T01 accepted | Approve the contract |
| INV-M2-T02b | Refuse the new inbound fields until they are built | `core/inventory` | XS | INV-M2-T02 | — |
| INV-M2-T03 | Contract: pack, unpack, move and nest handling units | `core/contracts` | S | INV-M2-T02 | Approve the contract |
| INV-M2-T04 | Contract: handling-unit view, trace, scan | `core/contracts` | S–M | INV-M2-T03 | Approve the contract |
| INV-M2-T05 | Pack topics: attribute definitions and handling-unit types; value check | `core/inventory` (domain) | M | INV-M2-T01 | — |
| PACK-T02 | Apparel pack: tracking topics | `packs/industry/apparel` | S | INV-M2-T05 | M2-Q3 |
| PACK-T03 | Paints pack, tracking topics only | `packs/industry/paints` (new) | S | INV-M2-T05 | M2-Q2, M2-Q3 |
| HOST-4 | Host loads the tracking topics; inventory's port member | `products/loomtiq/apps/api` (+ one inventory file, by exception) | S | INV-M2-T05, PACK-T02 | M2-Q5 |
| INV-M2-T06 | GS1 application-identifier parser | `core/inventory` (domain) | M | INV-M2-T01 | — |
| INV-M2-T07 | Tracking dimensions on the policy | `core/inventory` (**schema**) | M | INV-M2-T02b | — |
| INV-M2-T08 | Lot and attribute-value tables | `core/inventory` (**schema**) | M | INV-M2-T07 | — |
| INV-M2-T09 | Receipt and opening balance with lots | `core/inventory` | M | INV-M2-T08, HOST-4 | M2-Q9 |
| INV-M2-T10 | Handling-unit table | `core/inventory` (**schema**) | M | INV-M2-T09 | — |
| INV-M2-T11 | Receipt and opening balance with handling units; placement refuses handling-unit stock | `core/inventory` | M | INV-M2-T10 | M2-Q7 |
| INV-M2-T12 | Record a measured attribute | `core/inventory` | S | INV-M2-T11 | — |
| INV-M2-T13 | Pack and unpack | `core/inventory` (**schema**: movement types) | M | INV-M2-T12, INV-M2-T03 | — |
| INV-M2-T14 | Move handling units; nest one in another | `core/inventory` | M | INV-M2-T13 | — |
| INV-M2-T15 | Genealogy link table | `core/inventory` (**schema**) | S | INV-M2-T14 | — |
| INV-M2-T16 | Production report with lots, handling units and genealogy | `core/inventory` | M | INV-M2-T15 | — |
| INV-M2-T17 | Serials | `core/inventory` (**schema**) | M–L | INV-M2-T16 | M2-Q6 |
| INV-M2-T18 | Stock reads show lot, handling unit and variant; handling-unit view | `core/inventory` | M | INV-M2-T11, INV-M2-T04 | — |
| INV-M2-T19 | Trace backward and forward | `core/inventory` (raw SQL file) | M | INV-M2-T16, INV-M2-T04 | CTO office reviews the `.sql-escape.ts` |
| INV-M2-T20 | Barcode resolver query | `core/inventory` | M | INV-M2-T06, INV-M2-T10, INV-M2-T04 | M2-Q10 |
| INV-M2-T21 | HTTP routes and client for M2 | `core/inventory` (api, ui) | M | INV-M2-T12, INV-M2-T14, INV-M2-T16, INV-M2-T18, INV-M2-T19, INV-M2-T20 (and INV-M2-T17 if in M2) | — |
| INV-M2-ACPT | Acceptance scenarios: roll, bundle, drum | `products/loomtiq/apps/api` (tests) | M | INV-M2-T21, PACK-T02, PACK-T03 | M2-Q8, M2-Q12 |
| F11–F14 | Floor app: receive, put-away, transfer, move a handling unit | `products/loomtiq/apps/mobile` | — | **Not ready:** floor F03, F03b, F05, F10, and INV-M2-T21 | M2-Q4 |

## 3. Order and what runs in parallel

```text
INV-M2-T01 (ADR) ── owner and CTO office accept ──┐
                                                │
Lane A, core/contracts (chained: all edit src/index.ts)
  INV-M2-T02 ─► INV-M2-T03 ─► INV-M2-T04
     └─► INV-M2-T02b (core/inventory, merge right after INV-M2-T02)

Lane B, packs and host (starts after INV-M2-T01)
  INV-M2-T05 ─► PACK-T02 ─┐
         └─► PACK-T03 ─┤ (PACK-T02 and T03 in parallel)
                       └─► HOST-4 (runs alone: shared host files)
  INV-M2-T06 (any time after INV-M2-T01)

Lane C, core/inventory posting chain (strict: one schema task open at a time)
  INV-M2-T07 ─► INV-M2-T08 ─► INV-M2-T09 ─► INV-M2-T10 ─► INV-M2-T11 ─► INV-M2-T12 ─► INV-M2-T13 ─► INV-M2-T14 ─► INV-M2-T15 ─► INV-M2-T16 ─► INV-M2-T17
                     ▲ needs HOST-4

Lane D, core/inventory reads (not schema; next to Lane C, at most 2 open in the module)
  INV-M2-T18 (after INV-M2-T11) · INV-M2-T19 (after INV-M2-T16) · INV-M2-T20 (after INV-M2-T10, INV-M2-T06)

Then: INV-M2-T21 ─► INV-M2-ACPT ─► floor F11–F14 (after the floor lane)
```

- **Lane C is strict.** Each task touches `core/inventory/application` or the migration journal, and at most one schema-changing task per module may be open (development-at-scale §3).
- **Lane D** may run beside Lane C. The files don't overlap (`read-*.ts`, `infra/*-queries.ts`, new files), and §3 allows 2 open tasks in the same layer. Lane D must not start while a Lane C task is changing `infra/schema.ts`, so a INV-M2-T18 branch never needs a migration.
- **HOST-4 runs alone.** It edits shared host files (`ports.ts`, `pack-source.ts`).
- **INV-M2-T02b merges right after INV-M2-T02.** Otherwise inventory silently ignores the new lot and handling-unit fields on opening balance and production output (rule 10).

## 4. Rules for every task

Everything in [M1 README §3](../inventory-m1/README.md#3-rules-for-every-task) still holds:
- no raw SQL outside `*.sql-escape.ts`;
- balances change in stock key order;
- stock never goes negative;
- `checkMovementLine` on every line;
- the branch comes from the session;
- the `movement_type_chk` rule;
- the branch test and the replay test;
- the checks.

**This replaces one M1 rule.** "Lots, handling units and variants are still refused with `not_supported_yet`" ends task by task as each one ships.

What M2 adds:
- **Read first:** inventory-design §6.1, §6.3, §6.5–§6.7, §6.17, §8, §9; ADR-0011 §4; ADR-0024; ADR-0028 (INV-M2-T01).
- **New tables** get `standardColumns()`; `branchScopeColumns()` only when branch-owned; forced row-level security; and the two-tenant suite (`defineTenantIsolation`, copy `platform/testing/tests/integration/isolation.integration.spec.ts` `lotSubject`). Ownership per table is fixed in ADR-0028 D3 and D4.
- **Generators**, never hand-written schema SQL:
  1. `pnpm exec nx run core-inventory:db:generate -- --name <what_it_does>`
  2. for row-level security and the append-only triggers, `pnpm exec nx run core-inventory:db:generate -- --custom --name <what_it_does>`, filled with the exact `rowLevelSecuritySql({ schema: 'inventory', table, ownership })` output, and `tests/policies.spec.ts` gets a block for the table.
- **History tables are append-only.** Attribute values and genealogy links are listed in `infra/migration.json` `appendOnlyTables` and get triggers copied from `infra/migrations/0010_append_only_guard.sql` (rule 7, ADR-0011 §4).
- **No industry words in core code (rule 8).** Attribute codes and handling-unit types come only through the port (HOST-4). Core tests use neutral sample codes (`attr_a`, `type_box`). Industry words appear only in `packs/` and in INV-M2-ACPT.
- **Handling units never split across places** (ADR-0028 D5, from INV-M2-T11 on).

## 5. Questions, decided on 3 Dec 2026

The product owner decided each question as the "Recommendation" column says, with three additions:

- **M2-Q2:** also a distribution scenario in INV-M2-ACPT. No brewing pack in M2: the next client is in paints, and brewing has none yet.
- **M2-Q3:** the lists stand. The units they need are missing from the unit table (product scope, gap G10): a `platform/quantity` task comes before PACK-T02.
- **M2-Q6:** serials are out of M2 altogether: no table, no policy flag, no contract field, and INV-M2-T17 is not built. ADR-0028 D10 (revised on 3 Dec) says why: serial tracking will be a mode, decided when an edition needs it. Apparel and paints, the first two clients' industries, don't.

**After the industry pass (later on 3 Dec).** The owner added seven industries to the [product scope](../../inventory-product-scope.md#2-industries). Testing ADR-0028 against them changed D3 (a lot is identified by its item and code; the origin party is a field), D9 and D10 (serials, above) and D11 (the `00` day). §5a lists the tasks.

Only M2-Q1 is still open: the CTO office accepts ADR-0028, or not.

### 5a. Tasks to update once ADR-0028 is accepted

| Task | Change |
| --- | --- |
| INV-M2-T02 | A new handling unit may name its parent (D6). A new lot may name its origin party and the origin's own lot code; "supplier" leaves the lot (D3). No serial field (D10). Add a refusal for a receipt that disagrees with the lot it joins, naming the field |
| INV-M2-T03 | No `nestingDepthMax`. Add the refusal `handling_unit_full`. `handling_unit_too_large` stays only for several units in one command |
| INV-M2-T05 | `mayContain` (a list of type keys) replaces `mayContainHandlingUnits`. The pack check refuses a cycle and a chain longer than 5 |
| INV-M2-T06 | The parser reads any well-formed label and uses (00), (01), (02) with (37), (10), (11), (15), (17), (21) (D11). Put the GS1 fixed-length table in the task, from the standard. In (15) and (17), a day of `00` is the last day of that month; take the rule for (11) from the standard |
| INV-M2-T07 | No serial flag on the policy: `lot_tracked`, `expiry_required` and `handling_unit_tracked` only (D9, D10) |
| INV-M2-T08, T09 | A lot's code is unique per tenant and item. The origin party and the origin's lot code are fields. A receipt that names an existing lot joins it; an origin or a date it states must agree with the lot's, or it is refused (D3) |
| INV-M2-T17 | Out of M2. Its design is reopened as a serial mode, in its own ADR, when an edition needs serials (D10; product scope, gap G13) |
| INV-M2-T20 | A scanned batch is matched against the lot's code and the origin's code, so it may find more than one lot |
| INV-M2-T11, T13, T14 | The 500-line check in every posting that adds a stock line to a unit (a status change of part of a line and a reversal included), and when a unit is nested. A unit and everything nested in it stay in one place; an empty unit may be nested anywhere. Moving a nested unit alone takes it out of its parent (D6) |
| INV-M2-T16, T19 | Links are stored only for `madeFrom`. A trace reads report-level genealogy from the movement, and starts from a unit's current contents (D8) |
| INV-M2-ACPT | Add a distribution scenario (a labelled pallet of mixed cartons received in one posting, moved, one carton carried off, shipped) |
| New | A `platform/quantity` task for the missing units: carry the UN/ECE unit and package lists trade uses, so a pack only chooses from them (product scope, gap G10) |
| New | The receiving flow needs a rule for the lot code it sends: the code on the label, or a code of its own for each delivery. Inventory can't tell a reused code from a second delivery (ADR-0028 D3; product scope, gap G22). Decide it, as pack data, in the task that first passes lots from purchasing's goods receipt to inventory |
| New | The simulation's `counterpartOf` compares item, variant, status and status reason only. When M2 seeds lots, handling units, segments or owners, it must compare them too, or an "opposing" pair may not share its balance rows (INV-T34 review, 3 Dec) |
| New | A key's identity takes its ids from rows the posting has read, never from the command's own text. The contracts accept an id in upper case and keep it as sent, and a posting creates its keys in identity-text order (INV-T36). M1 keeps to this: item, place and source key come from loaded rows, and a variant that isn't found is refused. The task that first puts a lot, handling unit, segment or owner party on a key must keep to it, and adds the rule to `core/inventory/AGENTS.md` (INV-T36 review, 3 Dec) |

### 5b. The questions

| # | Question | Blocks | Recommendation |
| --- | --- | --- | --- |
| M2-Q1 | Accept ADR-0028 (D1–D12)? | INV-M2-T02 onward | Accept as drafted |
| M2-Q2 | The paint-drum exit needs paints data, but the paints pack is M5. Create a minimal `packs/industry/paints` now (handling-unit types and lot attributes only)? | PACK-T03, INV-M2-ACPT | Yes, minimal, version 0.1.0 |
| M2-Q3 | **Pack contents.** Apparel: lot attributes shade, width, weight per area (GSM), shrinkage %; handling-unit types roll (actual length, actual width, shade band, four-point score; holds 1 stock key), cone, bale, bundle (holds up to 20 keys), carton (up to 50), pallet (holds handling units). Paints: lot attributes viscosity, density, colour difference (ΔE), solids %, VOC; types can, drum, IBC, pallet. Unit codes for each decimal attribute? | PACK-T02, PACK-T03 | Confirm the lists. **Unit codes must exist in the reference unit table: the owner or tech lead names them.** I did not guess them |
| M2-Q4 | The floor app does not exist. Can M2 exit on the API-level scenarios (INV-M2-ACPT), with F11–F14 following the floor lane? Or should the floor lane (F01–F10) move ahead of M2? | F11–F14, the M2 exit wording | Exit on INV-M2-ACPT; the floor flows follow F10 |
| M2-Q5 | A new required port member breaks the host's typecheck until the host supplies it. Allow HOST-4 to change one inventory file (`application/ports.ts`) in the same pull request? | HOST-4, INV-M2-T09 | Yes, one named exception, approved by the tech lead |
| M2-Q6 | No exit scenario needs serials. Keep INV-M2-T17 in M2, or move it after the exit? | INV-M2-T17, part of INV-M2-T02 and INV-M2-T04 | Keep the contract field; build INV-M2-T17 after the exit if time is short |
| M2-Q7 | Handling-unit codes: in M2, must the client always send a code (a null code refused with `not_supported_yet`)? Or does the server number them through a host port over `platform/numbering` (`allocateBlock` needs `companyId`, which inventory commands don't have)? Leased ranges for offline printing (ADR-0005) are not built | INV-M2-T11 | M2: the client sends the code. Server numbering and leased ranges are one task each, planned with the floor lane |
| M2-Q8 | Paint drums are bought or made in litres while stock is kept in kilograms. Lot-tier (density) conversion is not built (`conversionTiers` = same, standard, item). Can the M2 drum scenario enter quantities in the base unit? | INV-M2-ACPT | Yes; lot-tier conversion is its own task after M2 |
| M2-Q9 | Are required lot attributes per edition (on the definition) or per item class? Item class lives in master data, and `item_copy` has no class | INV-M2-T05, INV-M2-T09 | Per edition in M2. Per item class later, with master data |
| M2-Q10 | A scanned location label: is it the location's `path` (unique per branch) or its `code` (not unique)? | INV-M2-T20 | `path`, matched case-insensitively |
| M2-Q11 | ~~Plan the variant check (finding 1b.1) as a small inventory task now?~~ | — | **Closed:** done in the M1 close-out (INV-T35 and its fix-up) |
| M2-Q12 | Design §11 runs the acceptance suites as golden datasets through the import toolkit, which doesn't exist yet. Run them as host integration specs for M2? | INV-M2-ACPT | Yes |
| M2-Q13 | Quality's "lot" is an inspection lot (`lot_code` text plus a quantity); inventory's lot is a batch of one item. Should quality later name inventory's `lotId`? | Glossary in INV-M2-T08 | Later, in a quality task. INV-M2-T08's glossary says how the two differ |

## 6. Not in M2

- Lot-tier and catch-weight conversion (M2-Q8).
- Lot status.
- Effective-dated policy versions.
- Store classes.
- Leased number ranges.
- Server-side handling-unit numbering (M2-Q7).
- Reservations and freezing by handling unit (M3).
- Branch transfers of handling units (M3).
- Subcontracting (M3).
- Outbox events, including `inventory.lot_created.v1` (M1-Q4 default still holds).
- Label printing.
- The cutting and packing edition modules (bundle generation, prepacks).
- Screens for lots and handling units on the web (a UI task after INV-M2-T21).

---


## Tasks in dependency order (parallel groups)

1. INV-M2-T01 (ADR), then the owner and CTO office accept it.
2. In parallel:
   - **Lane A:** INV-M2-T02 → INV-M2-T02b (merge at once) → INV-M2-T03 → INV-M2-T04.
   - **Lane B:** INV-M2-T05 → (PACK-T02 ∥ PACK-T03) → HOST-4 (alone); INV-M2-T06 any time.
3. **Lane C (strict):** INV-M2-T07 → INV-M2-T08 → INV-M2-T09 (also needs HOST-4) → INV-M2-T10 → INV-M2-T11 → INV-M2-T12 → INV-M2-T13 → INV-M2-T14 → INV-M2-T15 → INV-M2-T16 → INV-M2-T17 (if M2-Q6 keeps it).
4. **Lane D** (beside Lane C, never while a Lane C task has `infra/schema.ts` open): INV-M2-T18 after INV-M2-T11; INV-M2-T20 after INV-M2-T10 and INV-M2-T06; INV-M2-T19 after INV-M2-T16.
5. INV-M2-T21 → INV-M2-ACPT → F11–F14 (after the floor lane).

## Open questions for the owner, and the task each blocks

- **M2-Q1:** Accept ADR-0028 → blocks INV-M2-T02 onward.
- **M2-Q2:** Minimal paints pack now → blocks PACK-T03 and INV-M2-ACPT scenario 3.
- **M2-Q3:** Pack contents and **unit codes** → blocks PACK-T02 and PACK-T03.
- **M2-Q4:** Exit on API scenarios versus pulling the floor lane forward → blocks F11–F14 and the M2 exit wording.
- **M2-Q5:** HOST-4 may touch `core/inventory/application/ports.ts` → blocks HOST-4 and INV-M2-T09.
- **M2-Q6:** Serials in M2 or after → blocks INV-M2-T17.
- **M2-Q7:** Client-sent handling-unit codes only in M2 → blocks INV-M2-T11.
- **M2-Q8:** Base-unit quantities for drums (no density tier) → blocks INV-M2-ACPT.
- **M2-Q9:** Required lot attributes per edition, not per item class → shapes INV-M2-T05 and INV-M2-T09.
- **M2-Q10:** A location scan matches `path` → blocks INV-M2-T20.
- **M2-Q11:** closed; the variant check was done in the M1 close-out (INV-T35).
- **M2-Q12:** Acceptance as host integration specs, not the import toolkit → blocks INV-M2-ACPT.
- **M2-Q13:** Quality's inspection lot versus inventory's lot → glossary in INV-M2-T08, a later quality task.
- **Tech lead:** INV-M2-T17 decision 2 (which refusal for a serial number on an untracked item); INV-M2-T14's bounded per-level query versus a `.sql-escape.ts` file; INV-M2-T19's raw-SQL file needs CTO office review.
