# ADR-0026: Quality and incoming inspection: a core module that decides, with scoring methods registered by editions

|           |                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 30 Nov 2026 (D29)**, with the answers and the amendment in "Owner's answers" below; **amended 21 Dec 2026**: 4-point inspection in Phase 1 (see Amendment); **amended 24 Dec 2026**: a tenant sets its own point limits; **amended 25 Dec 2026**: a failed lot of production output stays held for an adjustment (see Amendment, 25 Dec 2026)                             |
| Builds on | [ADR-0002](0002-tiers-platform-core-editions.md) (tiers), [ADR-0004](0004-inventory-core.md) and [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) (inventory, statuses, approvals, measured attributes), [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (module boundaries), [ADR-0024](0024-pack-format-and-loading.md) (packs) |
| Design    | [quality-design.md](../quality-design.md)                                                                                                                                                                                                                                                                                                                                                                             |

## Context

The platform plan puts quality in the core tier, with fabric four-point and AQL "from the apparel pack". Inventory fixes four stock statuses and says a quality hold is `quality_hold` with reason `awaiting_qc`. The approved screen design has five inspection screens. Nothing yet says who owns the inspection data and the release decision, how an industry adds a scoring formula without core knowing the industry, or how a decision reaches the ledger.

A pack is data only (rule 8, ADR-0024), so the four-point score, which is a formula, cannot live in a pack. Paints, the second industry, must fit the same core with no core change.

## Decision

1. **A separate core module `core/quality`.** It owns inspection requests, standards, sampling plans, results, defects, dispositions and the supplier scorecard. It depends on inventory, master data and approvals only through their `index.ts`. Inventory and purchasing do not import it. Events connect them.
2. **Quality decides; inventory posts.** A disposition becomes an inventory command (`ChangeStatus`, or `Transfer` to a `quality` location) called through inventory's `index.ts`. Quality writes no inventory table (rule 2). The `commandId` is made once when the disposition is approved and stored on it, so a retry never posts twice. Stock leaves `awaiting_qc` only through a disposition: inventory refuses the status change without a quality `dispositionId`.
3. **Inspections start from an event.** Quality consumes `purchasing.goods_receipt_confirmed.v1` and creates one request per line that landed in `quality_hold` with reason `awaiting_qc`. The tracking policy decides what needs inspection, not quality; since the ADR-0025 amendment of 20 Dec 2026 a receipt line marked for inspection (`holdForInspection`) lands there too. A line with no matching standard becomes a visible `needs_standard` request.
4. **Standards, sampling plans and defects are configuration.** A standard is versioned and effective-dated, and selected by a decision table in `platform/rules` (`quality.inspection_standard`) by the precedence supplier, buyer and material, buyer, item class. Sampling plans have four methods (`all`, `fixed`, `percentage`, `acceptance_table`) and the tables are data. Core owns the schemas; the pack seeds the data.
5. **Scoring is a plug-in port with a registry.** A scoring method is a pure function pair (`scoreUnit`, `scoreLot`) with a zod parameter schema. Core ships `characteristic_limits` and `acceptance_count`. An edition module exports its own methods; the product host registers those of the editions switched on, at start. A standard that names an unregistered method is refused at save. Parameters (thresholds, bands) are data in the standard and the pack.
6. **Apparel specifics are edition code and pack data.** `four_point` (points per defect extent, points per 100 square units) and shade grouping live in an apparel edition module tagged `industry:apparel`. Fabric tests are plain characteristics. Shade groups and measured widths are written to inventory as measured handling-unit attributes.
7. **Measured results feed inventory attributes.** A characteristic may link to an inventory attribute definition. Its result is written to the handling unit or lot with `source: measured` through a new inventory command, `RecordAttributeValue`.
8. **Results are append-only; dispositions need approval where a rule says.** A correction voids a line with a reason. A concession (release of a failed lot) always needs approval, through the core `approvals` module, and the approver is never the person who captured the results. A disposition is posted only after approval, so the ledger holds no pending lines.
9. **The scorecard is a read model** (`supplier_period_stat`, per supplier, item class and month) projected from quality and purchasing events and rebuildable from them. Rank weights and grade thresholds are pack data with tenant overrides. Sharing with a supplier is out of scope until supplier sign-in exists.
10. **Permissions** use `quality.<menu>.<action>` with the catalogue's actions only. Override and reopening use `quality.inspection.approve`; publishing a standard uses `quality.standard.approve`.

## Owner's answers (30 Nov 2026)

- **Q1** Stock in `awaiting_qc` leaves that state only through a quality disposition.
- **Q2** Approvals: v1 checks an `approve` permission and that the approver is not the person who captured the result (D31). The approvals module comes later.
- **Q3** The scorecard isn't shared with suppliers in v1. It can be exported.
- **Q4** v1 covers incoming inspection and retest only.
- **Q5** The system picks the sample units after the goods receipt is confirmed.
- **Quality is sold on its own (amendment, D29).** A tenant may buy quality and inspection without purchasing or inventory, so `core/quality` must work alone:
  - **Inspection requests** come from three sources: the goods-receipt event when purchasing is switched on, and otherwise a request created on screen or imported. A request then describes its lot itself: supplier, item, quantity with unit, the supplier's lot code and the unit labels.
  - **A disposition** posts to inventory through a port only when inventory is switched on for the tenant. Otherwise it records the decision and changes nothing else.
  - **Items and suppliers** come from `core/master-data` ([ADR-0027](0027-item-master-in-master-data.md)), which every product includes.
  - **Plan entitlements** ([ADR-0019](0019-plan-entitlements.md)) switch the modules on and off. Quality never imports purchasing. It consumes purchasing's event only when that event exists.

## Consequences

- Inventory's plan gains `RecordAttributeValue`, and a `dispositionId` check on status changes out of `awaiting_qc`. Inventory M3 "quality hold and release" is split: inventory ships statuses, quality ships the decision.
- Purchasing's design must publish `purchasing.goods_receipt_confirmed.v1` with the fields in [quality-design §6.1](../quality-design.md#61-from-goods-receipt-corepurchasing-designed-in-purchasing-designmd).
- `ADR-0024` is extended: an edition module may declare schemas for its own pack topics, like a core module. The `tools/packs` check and the lint rules must allow it.
- The inventory design's "batch QC release" in the paints edition (§10.2) becomes core behaviour. Its wording should be updated when this ADR is accepted.
- The core `approvals` module must be designed before quality's command milestone.
- A new Nx project `core/quality` (generator), a new apparel edition module, and a `quality` topic folder in each industry pack.
- Core tests need properties for every method (determinism), sample selection, and the disposition state machine.

## Alternatives considered

| Option                                                                 | Why not                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Quality inside `core/inventory`**                                    | Inventory is the ledger and balances. Inspection has its own data, screens, standards and scoring, and changes for other reasons. Bundling it would also give inventory a dependency on supplier and approval rules. Inventory still enforces the status rules |
| **Quality inside `core/purchasing`**                                   | Inspection also applies to returns, retests, production output and other sources later. Purchasing would grow a second job (R24). The supplier link is an id and an event                                                                                      |
| **Four-point and AQL logic in core, with industry words behind flags** | Breaks rule 8. The four-point score is a fabric formula; core would name an industry                                                                                                                                                                           |
| **Scoring as JSON rules or an expression language in the pack**        | A pack is data, and a formula engine adds a language to review, secure and test. Two plain methods plus a code port cover the cases we know; a new formula is a small, testable function                                                                       |
| **Scoring in `platform/rules` decision tables**                        | Decision tables choose among options by context. They are not made for numeric aggregation over many defects. We still use them to pick the standard and the approval rule                                                                                     |
| **Quality posts its own movements or writes status columns**           | Breaks the one write path (rule 2) and splits stock truth again, a known failure mode ([inventory §2](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids))                                                                                   |
| **A quality flag on the lot**                                          | A flag is the "status as flags" failure mode ([inventory §2](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids)). The status and its reason are in the stock key (ADR-0011) and the decision record lives in quality                        |
| **Release by plain inventory `edit` right, no disposition**            | Fast, but a release then leaves no inspection, no approval and no concession trail. Offered as open question 1 in the design                                                                                                                                   |
| **Capture results in `jsonb`**                                         | Same reasons as inventory §6.5: JSON numbers become floats, and the scorecard needs typed, indexed values                                                                                                                                                      |

## Amendment, 21 Dec 2026: 4-point inspection in Phase 1

Status: **Accepted by the owner and the CTO office, 21 Dec 2026**: D1 to D8 as written, and the default for every question in "Decisions on open questions" below. It changes owner answer Q5 and decision 4 for Phase 1. [ADR-0002](0002-tiers-platform-core-editions.md) is accepted the same day, so the first edition module may be made.

**Context.** A warehouse inspects incoming fabric by the 4-point method. The inspector opens a ready request, picks a unit, records its length and width and its defects, and sees the points per unit live. The lot result then drives the release or reject decision, with a split for a lot where one unit fails. What the code does today, checked in the repository:

- The inspection states `in_progress` and `awaiting_decision` exist in the contract and the database check, and nothing writes them. The worklist card's Start is turned off.
- The worklist row's `standard` is always null, and the `needs_standard` state is not used. Decision 4 (standards, sampling plans, a decision table) is not built.
- Only the request, its stock keys and the disposition tables exist. There are no result tables, no scoring registry (decision 5) and no edition module: `products/loomtiq/modules/` is absent, and the module generator has no industry tag.
- `dispositionActions` is `release` and `reject`. `disposition_tenant_request_uk` allows one disposition per request.
- `decide-disposition.ts` allows a release from `ready` or `awaiting_decision` with no check of any result. Once results exist, releasing a failed lot would be an unapproved concession (rule 10).
- A request made of handling units cannot be moved from the worklist (`inspection_request_units_not_movable`).
- The pack check knows only the inventory and purchasing topics.

**Decision.**

**D1. Standards come from pack topics in Phase 1.** There are no standards tables, no sampling plans and no save or publish commands. The core topic `quality/standards.json` lists each standard, with its scoring method and the method's parameters. The edition module declares no pack topic of its own, so ADR-0024 needs no change. The method's own schema checks the parameters when the host starts, and a host test runs that check in CI. The pack holds industry defaults only. If a client's limits differ, the CTO office chooses between adopting the defaults, a documented edit of the pack values for that single deployment, and tenant-editable standards. ADR-0028 D1 is the precedent. Tenant-editable, versioned standards are a later lane. This replaces decision 4 for Phase 1.

**D2. The inspector picks the standard and the units.**

- The inspector chooses the standard at Start, with the pack's default preselected. Matching a standard automatically by item, supplier or unit type is later.
- The inspector picks or scans the next unit to inspect. A standard has `minimumUnits` (default 1), enforced when the inspection finishes. The lot result covers the units finished. Units not inspected follow the decision's default action.
- **This changes owner answer Q5**, "the system picks the sample units after the goods receipt is confirmed". Sampling plans and system-selected samples are a later task that changes how a request is created.

**D3. Results are append-only.** A result line is a measurement, a defect or a void. A correction is a new void row with a reason, never an update of a column. An inspection and an inspection unit change state once, like an inspection request.

**D4. The parameters are stored as canonical text.** The inspection keeps the parameters it was judged by in a `text` column of canonical JSON: keys sorted, every decimal a string. The method's schema refuses a JSON number where a decimal belongs. It is text, not `jsonb`, for the reason this ADR gave for result values: what was judged is stored byte for byte.

**D5. Words.** An industry's words (unit names, defect and zone names, severity classes, the standard's name) are pack data, referenced by message key. The host resolves them and serves them in the setup read. Neutral screen words ("Add defect", "Finish unit") are in the translation catalogue.

**D6. A decision may split a lot.** One command takes lines of mixed actions, and the stored action for a mixed decision is `partial_release`. It runs one nested status change with one derived command id and one movement, and the header reason code is `quality_partial`. A request with no inspection keeps today's behaviour. For a request with a result, the release rule follows the level that failed (amended by the owner, 23 Dec 2026): a failed package (unit) is never released, though the other units of its lot may be; a failed lot releases nothing of that lot; a failed receipt (the whole GRN or ASN) releases nothing of that receipt. Package and lot are built (#951, #952); the receipt level is a later task. Concession, reopening and override stay with decision 8 and are not built.

**D7. No sampling and no tenant standards in Phase 1.** See D1 and D2.

**D8. The 4-point method and its capture screen are edition code.** The `four_point` scoring method, its parameter schema and the capture screen live in `products/loomtiq/modules/fabric-inspection`, tagged `industry:apparel` (decision 6). Core holds only what a paint batch would also use: the inspection run, its units, measurement and defect lines, measures, verdicts, the scoring port with its registry, and the shapes of a standard and a defect catalogue. Core names no industry word.

**How a figure is worked out.**

- Length and width are stored as quantities with their unit, never as numbers (rule 3). The area factor is exact and comes from the unit table, not from a rounded conversion.
- The points per 100 square units are computed once, with decimal arithmetic, and **rounded once, half-up**, to the standard's `resultDecimals` (default 1). That rounded figure is the one shown, printed and compared with the limit. A figure at or below the limit passes.
- The lot figure is the plain mean of the finished units' stored, rounded figures, rounded once. An area-weighted figure is a later pack option.
- Scoring runs on the server. The screen shows the server's live figure. A capture on the handheld later needs the pure function in a project that runs anywhere, so it stays free of server imports.

**Decisions on open questions.** The owner and the CTO office accepted every default on 21 Dec 2026.

| #   | Question                                           | Default                                                                                                                                                                   |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Standards from pack topics, no tables              | Yes (D1)                                                                                                                                                                  |
| Q2  | Who picks the units                                | The inspector (D2)                                                                                                                                                        |
| Q3  | Where per-buyer limits live                        | The pack holds industry defaults only (D1). The client's limits are asked for before the pack values merge                                                                |
| Q4  | Accept ADR-0002 so the first edition module exists | Yes, accepted on 21 Dec 2026                                                                                                                                              |
| Q5  | Rounding and comparison                            | Round once, half-up, to one decimal. Compare the rounded figure. At or below the limit passes, so the paper report matches the verdict                                    |
| Q6  | The lot figure                                     | The plain mean of the stored, rounded unit figures                                                                                                                        |
| Q7  | Band edges, limits and a cap per linear unit       | The edges and limits in the approved screen design are placeholders. There is no per-length cap. They are confirmed before go-live                                        |
| Q8  | Parameters as text or `jsonb`                      | Canonical text (D4)                                                                                                                                                       |
| Q9  | Where words live                                   | Industry words in the pack, neutral words in the catalogue (D5)                                                                                                           |
| Q10 | Units that wait outside an inspection place        | For go-live, receive held units straight into a quality place, so the request is `ready`. A `requested` request made of units cannot start until a unit-aware move exists |
| Q11 | Header reason code of a mixed decision             | `quality_partial`, a plain code. The task confirms that inventory validates no list of codes                                                                              |
| Q12 | A `ready` request with no inspection               | Unchanged: it can still be released. Nothing yet knows which items need an inspection                                                                                     |
| Q13 | Parts of the mockups left out                      | Supplier length, joins and pieces, the other test tabs, pause, override, photos and the defect position map. They are recorded as deviations                              |
| Q14 | Where scoring runs                                 | On the server (above)                                                                                                                                                     |
| Q15 | Swapping the `disposition_action_chk` check        | Whichever the migration generator can produce; otherwise a plain custom migration, reviewed like any migration                                                            |
| Q16 | Choice of standard at Start                        | Explicit, with the pack default preselected (D2)                                                                                                                          |
| Q17 | An `industry:*` lint constraint                    | Deferred until a second industry's module exists                                                                                                                          |

**Consequences.**

- New tables in `core/quality` (inspection, unit, result lines, measures, verdicts and a per-unit decision line), each with `tenant_id`, forced row-level security and the two-tenant suite. The result tables are append-only. One migration changes the disposition action check. No raw SQL file and no new dependency.
- The first edition module, a generator option for the industry tag, and a pack check that knows the quality topics.
- New permissions `quality.inspection.view` and `quality.inspection.save`.
- Until the per-unit decision ships, a lot with one failed unit can only be rejected whole, so the two go out together.
- Not in this change: sampling plans, tenant standards, photos, override and reopening, scorecard events, and any edit of ADR-0024.

## Amendment, 24 Dec 2026: a tenant sets its own point limits

Status: **Accepted by the owner, 24 Dec 2026** (#1222). It changes D1 and D7 of the amendment above for the three point limits only.

**Decision.** A tenant may set the three point limits of a pack standard: the roll pass limit, the roll tolerance limit and the lot average limit. They are effective-dated tenant settings that overlay the pack's values. Defects, points, classes, grades and sampling stay in the pack. An inspection stores the limits it was started with, as today. Changing the limits needs a quality permission of its own. Versioned standards that a tenant edits as a whole (decisions 4 and 10) stay a later lane.

## Amendment, 25 Dec 2026: a failed lot of production output stays held for an adjustment

Status: **Accepted by the owner and the CTO office, 25 Dec 2026**, with [ADR-0039](0039-production-orders.md) (row 7 of its "What must exist first"). It adds one disposition action, `adjust`, for production output only. Unlike release and reject, it posts no inventory command (decision 2). Decision 8 is unchanged.

**Decision.**

- A production lot that fails a test is often corrected, not scrapped: more of a raw material or a thinner is mixed into it, and it is tested again. A disposition on a request whose source is a production order may therefore have the action `adjust`. The lot is neither released nor rejected: it stays held as `awaiting_qc`, and the request becomes `decided` with the action `adjust`.
- The order then dispenses the addition as an extra line and reports the added quantity on the same lot (ADR-0039 D5 and D6). That report opens a new inspection request for the lot. Every earlier run keeps its results and its disposition (decision 8: results are append-only).
- `adjust` needs `quality.disposition.save`, like any other disposition. It releases nothing, so it is not a concession and needs no approval (decision 8).
- **Other sources do not change.** A request from a goods receipt, or one created on screen or imported, follows D6 of the amendment of 21 Dec 2026, as amended by the owner on 23 Dec 2026: nothing is released at the level that failed. `adjust` is refused on any request whose source is not a production order.

**Consequences.** The disposition command gains the action `adjust`, refused for every other source, and one migration adds it to the disposition action check. It is its own task (ADR-0039, row 7), built after quality has an inspection source for production output (row 5).
