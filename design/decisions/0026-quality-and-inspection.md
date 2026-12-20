# ADR-0026: Quality and incoming inspection: a core module that decides, with scoring methods registered by editions

| | |
| --- | --- |
| Status | **Accepted by the owner and the CTO office, 30 Nov 2026 (D29)**, with the answers and the amendment in "Owner's answers" below |
| Builds on | [ADR-0002](0002-tiers-platform-core-editions.md) (tiers), [ADR-0004](0004-inventory-core.md) and [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) (inventory, statuses, approvals, measured attributes), [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (module boundaries), [ADR-0024](0024-pack-format-and-loading.md) (packs) |
| Design | [quality-design.md](../quality-design.md) |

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

| Option | Why not |
| --- | --- |
| **Quality inside `core/inventory`** | Inventory is the ledger and balances. Inspection has its own data, screens, standards and scoring, and changes for other reasons. Bundling it would also give inventory a dependency on supplier and approval rules. Inventory still enforces the status rules |
| **Quality inside `core/purchasing`** | Inspection also applies to returns, retests, production output and other sources later. Purchasing would grow a second job (R24). The supplier link is an id and an event |
| **Four-point and AQL logic in core, with industry words behind flags** | Breaks rule 8. The four-point score is a fabric formula; core would name an industry |
| **Scoring as JSON rules or an expression language in the pack** | A pack is data, and a formula engine adds a language to review, secure and test. Two plain methods plus a code port cover the cases we know; a new formula is a small, testable function |
| **Scoring in `platform/rules` decision tables** | Decision tables choose among options by context. They are not made for numeric aggregation over many defects. We still use them to pick the standard and the approval rule |
| **Quality posts its own movements or writes status columns** | Breaks the one write path (rule 2) and splits stock truth again, a known failure mode ([inventory §2](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids)) |
| **A quality flag on the lot** | A flag is the "status as flags" failure mode ([inventory §2](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids)). The status and its reason are in the stock key (ADR-0011) and the decision record lives in quality |
| **Release by plain inventory `edit` right, no disposition** | Fast, but a release then leaves no inspection, no approval and no concession trail. Offered as open question 1 in the design |
| **Capture results in `jsonb`** | Same reasons as inventory §6.5: JSON numbers become floats, and the scorecard needs typed, indexed values |
