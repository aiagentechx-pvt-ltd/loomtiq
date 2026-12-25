# ADR-0026: Quality and incoming inspection: a core module that decides, with scoring methods registered by editions

|           |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 30 Nov 2026 (D29)**, with the answers and the amendment in "Owner's answers" below; **amended 21 Dec 2026**: 4-point inspection in Phase 1 (see Amendment); **amended 24 Dec 2026**: a tenant sets its own point limits; **amended 25 Dec 2026**: a failed lot of production output stays held for an adjustment (see Amendment, 25 Dec 2026); **amended 25 Dec 2026, accepted 26 Dec 2026**: sampling plans, further inspection and photos of a defect (see the last amendment) |
| Builds on | [ADR-0002](0002-tiers-platform-core-editions.md) (tiers), [ADR-0004](0004-inventory-core.md) and [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) (inventory, statuses, approvals, measured attributes), [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (module boundaries), [ADR-0024](0024-pack-format-and-loading.md) (packs)                                                                                                        |
| Design    | [quality-design.md](../quality-design.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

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

## Amendment, 25 Dec 2026: sampling plans, further inspection and photos of a defect

Status: **Accepted by the owner and the CTO office, 26 Dec 2026**, as written (#1726). It changes D2, D7 and Q13 of the amendment of 21 Dec 2026, and the sentence of the amendment of 24 Dec 2026 that keeps sampling in the pack. It brings back the owner's answer Q5 of 30 Nov 2026. Its decisions are numbered S1 to S8, so that they are not mixed up with D1 to D8 of 21 Dec.

**Context.** The owner asked on 25 Dec 2026 for every flow of the approved screens and every step of the customer's inward process in the app. Three parts of inspection are drawn on those screens and named in that process (steps P07, P11 and P11a), and the amendment of 21 Dec leaves them out. What the screens show and what the code does today, checked on develop at `89de58eb`:

- `INS-Standards` gives each standard a sampling rule: the share of units to inspect with a minimum ("10% rolls, min 4"), how they are chosen (every nth, random or by hand), and what happens when a unit fails ("Increase to 30% and re-check", "Inspect 100%", "Hold lot"). A trims standard takes its sample size and its accept and reject numbers from the lot size.
- `INS-Decision` shows "Rolls inspected 12 / 40 · plan: 10%, min 4 · raised to 30% after a fail". Beside release and reject it offers "Hold and re-inspect: inspect 30% more rolls before deciding".
- `INS-FourPoint` has a photo on a defect.
- Today a standard has `minimumUnits` and nothing else about a sample. The inspector picks or scans each unit (D2), and D7 says "No sampling".
- A request has one inspection (`inspection_tenant_request_uk`), an inspection has one lot result, and a request has one disposition (`disposition_tenant_request_uk`). A finished inspection is not opened again (D3).
- The disposition action `adjust` (the amendment above) already keeps a lot held and is followed by a new request.
- A request can name the request it follows (`previousRequestId`). One request is allowed for a source line (`inspection_request_source_line_uidx`).
- Quality can already ask which units receiving flagged, through the host port `receivingFindings`. Today a finding is a package whose weight is beyond its tolerance.
- A defect line holds no photo. The gate and the goods receipt attach photos through `platform/files`.

**Decision.**

**S1. A sampling plan is part of a standard, in the pack.**

- A standard in `quality/standards.json` may carry a `sampling` block. A standard without one works as today: the inspector picks the units, and `minimumUnits` is enforced.
- The block states:
  - the method: `all`, `fixed`, `percentage` (with a minimum and an optional maximum) or `acceptance_table` (S7);
  - the basis: handling units or pieces;
  - the selection: `systematic` (every nth unit), `random` or `manual`;
  - whether flagged units join the sample (S3);
  - what a failed unit does to the sample (S5).
- There are still no plan tables and no save or publish command: D1 stands.
- **A tenant may set the plan's numbers:** the percentage, the minimum, the maximum, the fixed count, the higher percentage of S5 and the switch of S3. They are effective-dated tenant settings over the pack's values, as the point limits are (amendment of 24 Dec 2026), with a quality permission of their own. The method, the basis and the selection stay in the pack. **This changes the amendment of 24 Dec 2026**, which kept all of sampling in the pack.
- Options:
  - (a) In the standard, in the pack, with tenant numbers. _Chosen._
  - (b) Plan tables that a tenant edits and publishes. That is the lane of tenant-editable standards (decisions 4 and 10), which stays later.
  - (c) A setting of the branch. It would be a third place to look, and the point limits are already per tenant.

**S2. The system picks the sample when the inspection starts, and stores it.**

- At Start, not when the request is created: the inspector chooses the standard at Start (D2), and the plan belongs to the standard. Creating a request does not change.
- The units of the request are ordered by their code. `systematic` takes every nth unit from a starting place, and `random` draws without repeats. Both use a generator seeded by the request id, so a retry picks the same units. They are pure functions with property tests ([quality-design §4.3](../quality-design.md#43-sampling-plans)).
- The sample is stored with the inspection, one row per unit, with where the unit came from: the plan, a flag (S3), a failed unit (S5) or the inspector (S4). The rows are append-only (D3).
- With `manual` the inspector picks the units, and the plan's count is what must be finished.
- An inspection with a plan finishes only when every unit of its sample is finished. `minimumUnits` remains the rule for a standard without a plan.
- A request that has no handling units has nothing to pick from. The plan is skipped, and the run says so.
- A request that names several lots (#1643) is sampled lot by lot: the plan's count is worked out for each lot, so no lot is left out of the sample.
- **This changes D2 and D7.** It is the owner's answer Q5 again: the system picks the sample units.

**S3. Units that receiving flagged can always be in the sample. It is a switch, off by default.**

- When the switch is on, every unit of the request that has a receiving finding joins the sample, on top of the plan's count. The findings come through the port that exists. Other kinds of finding join as receiving records them.
- "Flagged units are always inspected" is one customer's rule, so core does not assume it (rule 8). The pack's value is off, and a tenant turns it on (S1).

**S4. An inspector may add a unit, and may take one out with a reason.**

- Adding a unit stays as it is today.
- Taking a unit out is for one that cannot be inspected, for example one that cannot be found. It needs `quality.inspection.save` and a reason code from the pack. It is a new row, not a delete. A unit that has a result is not taken out, and neither is a unit that joined through a flag (S3) or a failed unit (S5).
- When a unit from the plan is taken out, the system picks the next one by the same rule, while one is left.

**S5. More units are inspected in two ways. Neither opens a finished inspection again.**

- **By rule, while the inspection is open.** The plan says what a failed unit does: nothing, raise the sample to a higher percentage, or inspect every unit. When a unit is finished with the verdict `fail`, the sample grows, once. The inspection is still open, so no state goes back, and it cannot finish before the larger sample is done.
- **By hand, after the result.** The decision gets one more action, `inspect_more`, with the number of further units. It works as `adjust` does:
  - it posts no inventory command, and the stock stays `awaiting_qc`;
  - the request becomes `decided` with the action `inspect_more`;
  - in the same transaction a new request is created for the same stock. It names the request it follows (`previousRequestId`) and keeps that request's source document, so the receipt level of D6 and the receiving findings still apply to it.
- `inspect_more` is for every source. It needs a finished inspection on the request and the permission `quality.disposition.save`. It covers the whole request, never some units of it.
- **A lot whose result is `fail` needs a second person.** A further round can turn the verdict, so asking for it is treated as a concession is (decision 8): it also needs `quality.inspection.approve`, from a person who captured none of the results. A lot that has not failed needs no approval, because `inspect_more` releases nothing.
- It is refused when every unit of the lot has a result. A request without handling units has one result for the whole lot, so it is always refused there. Testing the same stock again is a retest, which this amendment does not change.
- Options for "by hand":
  - (a) Open the finished inspection again. Rejected: D3.
  - (b) A second inspection under the same request. The request would go back from `awaiting_decision` to `in_progress`, and both unique keys named in the context would change.
  - (c) A new request that follows the first. _Chosen._ Nothing goes back, each round keeps its results and its decision, and it is the shape `adjust` already has.

**S6. The newest round decides, and it counts every unit inspected so far.**

- A follow-up request runs with the standard and the stored parameters of the request it follows (D4). Limits that a tenant changed in between do not apply, because units of both rounds are judged together. This narrows D2 for a follow-up: its standard is not chosen again.
- Its sample is picked from the units that have no result in an earlier round. A unit is inspected once.
- Its lot result is worked out over every unit finished in any round. The earlier lot results stay as they were stored.
- D6 reads over the rounds: a unit that failed in any round is never released, and the lot verdict is the newest one. The receipt level does not change.
- A lot that was first decided `inspect_more` did not pass the first time, and the first-pass figure counts it so.

**S7. Accept and reject numbers may follow the lot size.**

- The method `acceptance_table` names a table in a new pack topic, `quality/sampling-tables.json`. A row is a band of lot size with a sample size and, for each severity class of the standard, an accept number and a reject number. Core knows bands and numbers only. Which published table an industry uses is pack data (rule 8).
- At Start the row for the lot size is resolved and stored with the inspection's parameters (D4). The scoring method `acceptance_count` reads its numbers there, so a later edit of the table changes no past result.
- With the basis `pieces` the sample is a number of pieces. The inspector states how many pieces of each opened unit were checked, and the inspection finishes when the pieces checked reach the sample size. The pieces checked are stored on the inspection unit.

**S8. A defect may have photos.**

- Up to five photos on a defect line, attached through `platform/files` as the gate and the goods receipt do.
- A photo belongs to its defect line and is kept as long as that line, which is never deleted. Voiding the line keeps the photo (rule 7). A shorter keeping time would be one decision for every photo in the product, not for quality alone.
- A photo is read through quality, with `quality.inspection.view` in the branch. There is no public link, and a supplier user never sees it (ADR-0031 D5).
- **This changes Q13** for the photo of a defect and for the defect position map. The map only draws where each defect lies along the unit, which the defect lines already hold, so it is a screen task with no new data. A photo of a unit that has no defect stays out.

**What does not change.** D1, D3, D4 and D8 of 21 Dec, the levels of D6, and decision 8. Standards that a tenant edits as a whole stay a later lane. Several tests on one lot (laboratory, shade, shrinkage) and the concession are separate decisions.

**Decisions on open questions.** Each has a recommended default.

| #   | Question                                     | Default                                                                                                                                                                                                                                       |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | May a tenant set the plan's numbers          | Yes, as it sets the point limits (S1)                                                                                                                                                                                                         |
| Q2  | What seeds the choice of units               | The request id, as the design says (S2)                                                                                                                                                                                                       |
| Q3  | How often a failed unit raises the sample    | Once for an inspection (S5)                                                                                                                                                                                                                   |
| Q4  | A limit on the number of rounds              | None. Every round is on record, a failed unit stays failed, and a lot that failed needs a second person for each further round (S5). A cap can become a field of the plan                                                                     |
| Q5  | Who may ask for more units by hand           | `quality.disposition.save`. For a lot that failed, also the approval of decision 8 (S5)                                                                                                                                                       |
| Q6  | The lot size that a table is read with       | The number of handling units, or the quantity in pieces for the basis `pieces` (S7)                                                                                                                                                           |
| Q7  | Photos on a defect                           | Five at most, each within the size limit of a gate photo (S8)                                                                                                                                                                                 |
| Q8  | Where the photo is taken                     | On the capture screen, which is the web app on a tablet. The handheld follows when it captures results                                                                                                                                        |
| Q9  | When the apparel pack's standard gets a plan | Not before the client has confirmed its figures, so go-live does not change. The proposal is what `INS-Standards` draws: 10 percent with a minimum of 3, every nth unit, 30 percent after a failed unit, and the switch for flagged units off |

**Consequences.**

- Contracts: the `sampling` block of a standard, the sample on the inspection run, the action `inspect_more`, the request that a request follows, and photo ids on a defect line. A new request field is optional and a new result field has a default, so an old retry keeps its fingerprint (rule 11).
- Tables in `core/quality`: the sample units of an inspection (append-only), and the pieces checked on an inspection unit. A follow-up uses `previousRequestId`, so the link needs no column. The key that allows one request for a source line is narrowed to requests that follow no other. One migration does this and adds `inspect_more` to the disposition action check. Each new table has `tenant_id`, forced row-level security and the two-tenant suite. No raw SQL file and no new dependency.
- The pack check learns the topic `quality/sampling-tables.json` and the `sampling` block.
- The tasks are written after the answer. They take their turn in quality's migration queue after #1482 and #1483. The `acceptance_count` method is its own task and comes before S7.
- A standard that has no plan does not change, so nothing changes for a tenant until its pack standard gets one.

**Alternatives considered:** the options under S1 and S5, and two more.

- **Pick the sample when the request is created**, as answer Q5 first said. Rejected for now: the standard is not known until Start (D2). When standards are matched automatically, the pick can move earlier without changing what is stored.
- **Treat "inspect more" as reopening by an approver** ([quality-design §4.4](../quality-design.md#44-results-and-defects)). Rejected: it changes a finished inspection, and it puts a routine step of the plan behind an approval.
