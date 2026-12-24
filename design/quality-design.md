# Quality and incoming inspection: design

| | |
| --- | --- |
| Status | Draft for the owner and the CTO office. Changes to the model need an ADR |
| Scope | The industry-neutral quality core (`core/quality`): inspection requests, standards, sampling, results, defects, dispositions and the supplier quality scorecard. How an edition adds a scoring method. The interface it needs from goods receipt and from inventory |
| Decision record | [ADR-0026](decisions/0026-quality-and-inspection.md), accepted 30 Nov 2026. **Its "Owner's answers" win over this design where they differ.** In particular, quality is sold on its own: it works without purchasing or inventory, and items and suppliers come from `core/master-data` ([ADR-0027](decisions/0027-item-master-in-master-data.md)) |
| Related | [Inventory design](inventory-design.md) (§6.5, §6.7, §6.9, §6.11), [ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md), [ADR-0024 packs](decisions/0024-pack-format-and-loading.md), [ADR-0008 idempotent commands](decisions/0008-idempotent-commands.md), [warehouse screens, §3.2 stock states](tasks/warehouse-ui/README.md#32-stock-states-decision-d8-approved-25-nov-the-mapping-below) |

## 1. Summary

Stock that needs a quality check lands in `quality_hold` with reason `awaiting_qc` ([inventory §6.9](inventory-design.md#69-inventory-status)). Without a design, nothing owns what happens next. The usual shortcut is a grade, a status flag and a note on the receiving record, and a release then becomes a quantity edit.

The design in one paragraph: **`core/quality` owns the decision, inventory owns the stock.** A goods receipt event creates an **inspection request**. The request resolves a versioned **standard** (which characteristics, which sampling plan, which scoring method, which pass rule). An inspector captures **results** and **defects** per sample unit. A **scoring method** turns them into a unit result and a lot result. A person records a **disposition** (release, partial release, hold, reject, rework, use as is). Where a rule says so, it is approved first. Then quality calls inventory's commands, which post a `status_change` or a `transfer` movement. Quality never writes inventory tables (rule 2).

Everything that differs by industry is data (defect catalogue, sampling tables, thresholds, reason codes, in the pack) or one small piece of code in the edition: a scoring method. The four-point fabric score and shade grouping are apparel code. A paint batch release needs no edition code at all (§5).

## 2. Goals and non-goals

| ID | Goal |
| --- | --- |
| Q-G1 | **Nothing waits unseen.** Every receipt that lands in `awaiting_qc` has an open inspection request, or a visible reason why not. |
| Q-G2 | **The stock follows the decision.** A disposition and its inventory movement are linked, idempotent and replayable. Stock never leaves `quality_hold` except through a disposition (§7.3). |
| Q-G3 | **Neutral core.** No fabric, paint, buyer or country word in `core/quality`. A second industry is a pack, and code only where a scoring method is new. |
| Q-G4 | **Exact and reproducible.** Measurements are decimal strings with units. A result always says which standard version, sampling plan and method produced it. |
| Q-G5 | **History stays.** Results are appended. A correction voids a line with a reason and adds a new one. A posted disposition is never edited. |
| Q-G6 | **Works offline on the floor.** Capture commands are idempotent and replayable from the tablet queue ([ADR-0008](decisions/0008-idempotent-commands.md)). |

**Not in the first release:** in-process and final inspection (the model allows them, §4.1); supplier-facing sharing, which needs supplier sign-in, a platform change that needs its own ADR; statistical process control; calibration of instruments; non-conformance and corrective-action workflows; automatic meter feeds from inspection machines (a connector later).

## 3. Vocabulary

| Term | Meaning |
| --- | --- |
| Inspection request | A demand to inspect a lot, or some of its handling units. Made by an event or by hand. |
| Standard | A versioned, effective-dated set of rules for what to inspect and how to judge it. |
| Characteristic | One thing measured or judged: width, GSM, viscosity, shade match, "free of odour". Has a typed value and limits. |
| Sampling plan | How many units to inspect for a lot size, and how many defects are acceptable. |
| Sample unit | One unit actually inspected: a handling unit (a roll, a drum) or a counted piece. |
| Defect | A fault found in a sample unit: a code from the defect catalogue, a count, an optional extent (length), a photo. |
| Scoring method | Pure code that turns a unit's measurements and defects into measures, a grade and a verdict. Core ships two; an edition adds more. |
| Verdict | `pass`, `within_tolerance` or `fail`, for a unit and for the lot. |
| Disposition | The decision on the lot or on parts of it: release, hold, reject, rework, use as is. |
| Concession | A release (use as is) of stock that failed its standard. Always needs approval. |

## 4. Model

### 4.1 Inspection request

`inspection_request`: id, `kind` (`incoming`, `retest`, `ad_hoc`), the source document reference (module, document type, document id, line id, all strings), item, variant, lot, the handling units to inspect, quantity with unit, branch, `due_date` (a business date), priority, state, and the resolved standard id and version.

State: `needs_standard` (nothing matched: visible, never silent) → `requested` → `ready` (material is at the inspection place) → `in_progress` → `awaiting_decision` → `decided` or `cancelled`. The kanban of the inspector worklist is this state.

- **Incoming** requests come from the goods receipt event (§6). One request per goods receipt line.
- **Retest** requests come from a lot's retest date (a daily job reads inventory's `ExpiringStock` query). This keeps pharma-style retest possible without building it.
- **Ad hoc** is the "request material" button: any inspector or storekeeper asks for a lot to be inspected.
- A re-inspection after rework is a new request that points to the previous one.
- **Due date** comes from the demand when the source knows it (the cut date), else from the standard's turnaround.

### 4.2 Standards and characteristics

> **Phase 1 (21 Dec 2026):** there are no standards tables. Standards come from the pack topic `quality/standards.json`, and the inspector chooses one at Start ([ADR-0026 amendment, D1 and D2](decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)). The versioned, tenant-editable standards below are a later lane. A tenant may set the three point limits of a pack standard itself ([amendment of 24 Dec 2026](decisions/0026-quality-and-inspection.md#amendment-24-dec-2026-a-tenant-sets-its-own-point-limits)).

`inspection_standard` is versioned and effective-dated. A published version is immutable; a change is a new version (rule 7). It holds:

- a name, a scope (item class, optional item, optional supplier, optional buyer) and a level (`lot` or `unit`);
- a list of **characteristics**;
- a **sampling plan** reference;
- a **scoring method** key with parameters (§4.5);
- the pass rule: which severity classes and how many defects fail the lot, and the grade bands;
- a turnaround (hours).

A **characteristic**: code, label key, value type (decimal with unit, text, boolean, enumerated), `level` (`unit` or `lot`), limits (min, max, target, tolerance as decimal strings with the unit), whether it is required, and an optional **attribute link** to an inventory `attribute_definition` (for example `usable_width`). A linked result is written back to the handling unit or lot as a **measured value** with `source: measured` ([ADR-0011 §4](decisions/0011-inventory-allocation-and-stock-segregation.md)), so allocation uses what the inspector measured. Quality does not write the attribute table: it calls inventory's command (§6.2).

**Which standard applies** comes from the decision table `quality.inspection_standard` in `platform/rules`, by the precedence the approved screen design shows: supplier, then buyer and material, then buyer, then item class default. The first match wins and its id and version are stored on the request. Packs seed the default standards.

### 4.3 Sampling plans

> **Phase 1 (21 Dec 2026):** there are no sampling plans. The inspector picks or scans the next unit, and a standard's `minimumUnits` (default 1) is enforced when the inspection finishes ([ADR-0026 amendment, D2 and D7](decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)). The plans below come later and change how a request is created.

A sampling plan is configuration, a row set per tenant seeded from the pack. A plan has a `method`:

| Method | Rule | Example |
| --- | --- | --- |
| `all` | Inspect every unit | Small, valuable lots |
| `fixed` | A fixed number of units | One drum per batch |
| `percentage` | A percentage of units, rounded up, with a minimum and an optional maximum | 10% with a minimum of 4 rolls |
| `acceptance_table` | Bands of lot size give a sample size and, per severity class, an accept number and a reject number | An AQL table: critical 0, major 2.5, minor 4.0 |

A plan states its **basis**: handling units, or pieces. Selecting the sample units is deterministic: the units are ordered by code and chosen with a generator seeded by the request id, so a replay picks the same units. An inspector may add units; removing a selected unit needs a reason. The core ships the lookup and selection as pure functions with property tests.

### 4.4 Results and defects

- `inspection` is one run on a request (one open run per request). It holds the sample units.
- `inspection_unit` is one sample unit (a handling unit or a piece), with its measured dimensions, state (`open`, `finished`) and its unit score.
- `characteristic_result`: unit (or lot), characteristic, typed value (one typed column per type, as inventory's `lot_attribute`), unit of measure, who, device, when, and `voided_at` with a reason when replaced.
- `defect_record`: unit, defect code, severity class (from the catalogue), count, extent (decimal with unit, optional), position (optional text), photo file references (`platform/files`), who, device, when, and `voided_at` with a reason.

Rules: a result outside its limits is stored as measured, never clamped. Finishing a unit freezes it. Reopening a unit or the inspection needs `quality.inspection.approve` and a reason; the old lines are voided, not deleted. A disposition that has been posted cannot be reopened: a new request (retest) is raised instead.

### 4.5 Scoring methods: the plug-in point

A **scoring method** is a registered, pure function pair. It has no database access and no clock.

| Part | Contents |
| --- | --- |
| `key` | `acceptance_count`, `characteristic_limits`, `four_point` |
| `paramsSchema` | A zod schema for the method's parameters, stored on the standard and validated when the standard is saved |
| `scoreUnit(unit, params)` | Input: the unit's measured dimensions and characteristic results (quantities with units), its defects with their catalogue entries. Output: `measures` (a map of named decimal strings with units, for example `points_total`, `points_per_100`), a `grade` code (optional) and a `verdict` |
| `scoreLot(unitScores, lotSize, params)` | Output: lot `measures`, `grade`, `verdict` and the reasons (which rule failed, with the value) |

The core ships two methods:

- `characteristic_limits`: a unit passes when every required characteristic is within its limits; within a tolerance band it is `within_tolerance`. This is enough for a paint batch, a trim or a chemical.
- `acceptance_count`: counts defects per severity class against the plan's accept and reject numbers.

**Registry.** `core/quality` exports `ScoringMethodRegistry` and the method contract from its `index.ts`. An edition module exports its method from its own `index.ts`. The product host registers the methods of the editions switched on, at start, the same way it hands packs to modules ([ADR-0024 point 5](decisions/0024-pack-format-and-loading.md)). Core never imports an edition (rule 6). A standard that names a method no edition registered is refused at save with the method key in the message. The method used and its version are stored on every result.

**What stays data.** Defect catalogue (codes, severity, whether an extent is recorded, unit), sampling tables, thresholds and grade bands (method parameters), reason codes, standards. **What is code.** The formula of a method.

### 4.6 Lot result and disposition

The lot result is computed by `scoreLot` when the last sample unit is finished, and stored with the method, standard version and sampling plan. The request moves to `awaiting_decision`. A person with `quality.inspection.approve` may **override** the computed grade or verdict, with a reason. The override is stored next to the computed one, never instead of it.

A **disposition** has lines, one per handling unit or per quantity block, so a lot can be split (partial release, shade groups):

| Action | Meaning | Stock effect through inventory |
| --- | --- | --- |
| `release` | Fit for use | `status_change` to `available` |
| `hold` | Not decided yet, or waiting for a test, relaxation or a supplier answer | `status_change` within `quality_hold`, to a reason from the pack, with an optional release-after time |
| `reject` | Not fit | `status_change` to `blocked` (or `damaged`) with a reason; the return or scrap follows (§4.7) |
| `rework` | To be sorted, rewound or re-tested | Stays `blocked` or `quality_hold` with reason `rework`; a re-inspection request is raised |
| `use_as_is` (concession) | Failed, but accepted by someone entitled | `status_change` to `available`, and a concession record (who, why, who asked) |

State: `draft` → `submitted` → `awaiting_approval` (only when a rule asks) → `approved` → `posting` → `posted`; or `refused` or `cancelled`. Every disposition line carries a reason code from the pack, which says its inventory status and reason, so the core holds no status words of its own beyond the four fixed statuses.

**Approval.** The decision table `quality.disposition_approval` (who, levels, thresholds, per branch, per standard) decides. A concession always needs approval. A release of a failed lot is a concession. The person who captured the results may submit but never approves. Approval goes through the core `approvals` module ([ADR-0011 §6](decisions/0011-inventory-allocation-and-stock-segregation.md)); a disposition is posted only after approval, so the ledger never holds a pending line.

### 4.7 The stock effect

On `approved`, quality calls inventory's `ChangeStatus` (or `Transfer` for moves to a `quality` location) through inventory's `index.ts`, with one line per handling unit, in one command. The `commandId` is made once when the disposition is approved and stored on it, so a retry is a replay. The result (the movement id) is stored on the disposition, and the state becomes `posted`.

- If inventory refuses (`status_not_allowed`: the stock is no longer in `quality_hold`; `period_closed`), the disposition stays `posting` and shows the structured error. A job retries transient errors with the same `commandId`; a person resolves the others.
- A reject is followed by a return to the vendor or a scrap. Quality does not decide that: it publishes the disposition, purchasing may draft a claim, and a person posts the return or scrap through inventory.
- Quality moves stock between locations only to a `quality` location (quarantine), never to storage. Put-away stays with inventory.

## 5. Industries

### 5.1 Apparel

Core carries everything except two things. Standards for fabric, the AQL tables, the defect catalogue and shade words are pack data. Fabric tests (shrinkage, GSM, width, colour fastness) are ordinary characteristics linked to HU or lot attributes, so they need no code.

| Piece | Where | What |
| --- | --- | --- |
| Four-point scoring | Apparel edition module `fabric-inspection`, tag `industry:apparel` | Method `four_point`. A defect's points come from its extent band (data in the pack). The unit score is points per 100 square units of the unit's measured length and width, converted with `platform/quantity`. A unit with too many points fails; the lot grade is a function of the average |
| Shade grouping | Same module, command `GroupShades` | Reads each roll's measured colour values, puts rolls into bands from the pack's tolerance, and writes `shade_group` as a measured HU attribute through inventory. The disposition screen then selects rolls by shade group for a partial release |
| Four-point capture screen | Same module, `ui/` | Registered against method key `four_point`. It records defects by metre and zone and shows points per 100 as the roll is inspected. It calls the core capture commands |
| Pack data | `packs/industry/apparel/quality/` | `defects.json`, `sampling-plans.json`, `standards.json` (defaults), `disposition-reasons.json`, `scorecard.json`, and for the edition's method `four-point.json` (extent bands, roll and lot limits, grade bands) and `shade-bands.json` |

**Phase 1 (21 Dec 2026):** only the defect catalogue and the standards are pack topics. The `four_point` parameters (extent bands, limits, grade bands) sit inside the standard in `quality/standards.json`, so there is no `four-point.json` and the edition module declares no topic of its own ([ADR-0026 amendment, D1 and D8](decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)). Sampling plans, shade grouping and the scorecard come later. The paragraph below applies from then.

The edition module declares the schema of its own pack topics and exports them from its `index.ts`, the way a core module does in ADR-0024. This extends that rule to edition modules (open point in the ADR).

### 5.2 Paints (checked against inventory §4.1)

A batch lands in `quality_hold` with reason `awaiting_qc` ([inventory §6.9](inventory-design.md#69-inventory-status)). Its standard lists viscosity, density, solids and VOC as `lot`-level characteristics linked to lot attributes (the paints pack seeds the definitions), with `characteristic_limits` and a plan of one sample. Release is a disposition. Density measured here is the lot attribute the tier-3 unit conversion uses ([inventory §6.4](inventory-design.md#64-quantities-and-units)), so a linked result feeds it. Nothing in core changes. A colour-difference method (ΔE from measured colour values) is one more scoring method in the paints edition when needed.

The [inventory design §10.2](inventory-design.md#102-edition-modules-code-on-top-of-the-core) lists "batch QC release" as a paints edition module. With this design that is core behaviour, and the paints edition holds only methods that differ. This is the M5 exit test for quality: the paints standard and acceptance suite pass with no change to core code.

## 6. Interfaces with other modules

### 6.1 From goods receipt (`core/purchasing`, designed in `purchasing-design.md`)

Quality needs one event. The names are a proposal for the purchasing author to confirm.

`purchasing.goods_receipt_confirmed.v1`, from the outbox, at least once, one per confirmed receipt (a partial receipt is its own event):

| Field | Meaning |
| --- | --- |
| `eventId`, `occurredAt` | Deduplication key and instant |
| `goodsReceiptId`, `number`, `branchId`, `supplierId`, `businessDate` | The document, supplier party id, the plain date at the branch |
| `purchaseOrderId` (optional), `buyerId` (optional) | Used by standard selection and the scorecard |
| `lines[]` | One per received line |
| `lines[].lineId`, `itemId`, `variantId`, `lotId` | What and which lot |
| `lines[].quantity` | `{ value, unit }`, a decimal string and its unit |
| `lines[].handlingUnits[]` | `{ id, code }` of each roll, drum or pallet received |
| `lines[].locationId`, `statusAfter`, `statusReasonAfter` | Where the stock landed and its status |
| `lines[].movementId` | The inventory receipt movement |
| `lines[].dueDate` (optional) | A date the demand needs the result by |

**Trigger.** Quality creates a request for each line whose `statusAfter` is `quality_hold` and `statusReasonAfter` is `awaiting_qc`. Purchasing and inventory decide that from the item's tracking policy ("status-controlled"); quality does not decide it. It does not require a flag from purchasing. A line that is already `available` is never inspected unless someone asks (ad hoc). A duplicate event creates nothing: the request is unique per `(goodsReceiptId, lineId)`.

### 6.2 What quality needs from inventory

Quality calls these through `core/inventory`'s `index.ts`. Items marked new are not in [inventory §7](inventory-design.md#7-commands-queries-and-events) and must be added to inventory's plan.

| Need | Status |
| --- | --- |
| `ChangeStatus` with a line per handling unit and a reason code, and `Transfer` to a `quality` location | Exists in the design (M1) |
| `HandlingUnitContents`, `OnHand` filtered by status and reason | Exists |
| `ExpiringStock(window)` for retest requests | Exists |
| `RecordAttributeValue` (a measured value on a handling unit or lot, with source, who, when, why) | **New**: [ADR-0011 §4](decisions/0011-inventory-allocation-and-stock-segregation.md) requires the history, but §7 lists no command |
| A `ChangeStatus` out of reason `awaiting_qc` carries a `dispositionId` | **New**, see §7.3 and open question 1 |
| `inventory.status_changed.v1` consumed by quality, to close a request whose stock was changed another way | Exists |

## 7. Commands, queries and events

### 7.1 Commands

Every command goes through `platform/write` with a `commandId` and is idempotent ([ADR-0008](decisions/0008-idempotent-commands.md)). Quality writes its own events through `platform/connect` in the same transaction, as inventory does.

| Group | Commands |
| --- | --- |
| Requests | `CreateInspectionRequest` (also the handler of the goods receipt event), `CancelInspectionRequest`, `MarkRequestReady` |
| Standards | `SaveStandardDraft`, `PublishStandard`, `SaveSamplingPlan`, `SaveCatalogueDefect` (tenant additions to the pack's catalogue) |
| Capture | `StartInspection`, `RecordCharacteristicResult`, `RecordDefect`, `VoidResultLine`, `FinishUnit`, `FinishInspection`, `ReopenInspection`, `OverrideLotResult` |
| Decision | `SaveDisposition` (draft), `SubmitDisposition`, `ApproveDisposition`, `RefuseDisposition`, `CancelDisposition` |
| Edition | `GroupShades` (apparel module) |

### 7.2 Queries

| Query | Used by |
| --- | --- |
| `InspectionWorklist(filter: state, kind, due, inspector)` with counts per state | Inspector worklist |
| `InspectionRequestDetail(id)` and `InspectionRun(id)`: units, results, defects, live unit scores | Capture screens |
| `LotResult(requestId)`: computed and overridden result, shade groups (from HU attributes), per-unit tests, resulting stock by state | Lot result and disposition |
| `StandardList`, `StandardVersion(id)`, `ResolveStandard(item, supplier, buyer, date)` (a preview of the precedence) | Standards and sampling plans |
| `SamplingPlanList`, `SampleSizePreview(plan, lotSize)` | Standards and sampling plans |
| `SupplierScorecard(period, supplier?, itemClass?)` | Scorecard |

### 7.3 Events

Versioned, from the outbox, at least once; consumers deduplicate on `eventId`.

| Event | When | Consumers |
| --- | --- | --- |
| `quality.inspection_requested.v1` | A request is created | Reporting |
| `quality.lot_result_recorded.v1` | A lot result is final (computed or overridden): verdict, grade, measures, per-unit verdicts | Scorecard, purchasing |
| `quality.disposition_posted.v1` | The inventory movement is posted: lines with action, quantity, reason, movement id; concession flag | Scorecard, purchasing (claim draft), reporting |
| `quality.standard_published.v1` | A standard version is published | Reporting |

**Rule of release.** Stock leaves `awaiting_qc` only through a disposition. Inventory enforces it by refusing a `ChangeStatus` from that reason without a `dispositionId` that quality issued (open question 1).

### 7.4 Errors

Structured, like inventory's: `no_standard` (the request cannot start; carries the item and supplier), `unknown_scoring_method` (carries the key), `inspection_not_finished` (a disposition needs a finished inspection; carries the open units), `approval_required`, `separation_of_duties` (the approver captured the results), `stock_not_in_hold` (inventory refused; carries the stock key and status), `idempotency_conflict`, `version_conflict`, `period_closed`.

## 8. Permissions and separation of duties

Keys are `quality.<menu>.<action>` with the actions the catalogue allows: save, view, edit, cancel, approve, print, export ([platform/auth](../platform/auth/AGENTS.md)). A report screen allows only view, print, export.

| Key | Allows |
| --- | --- |
| `quality.request.view`, `.save`, `.cancel` | See, create (ad hoc), cancel requests |
| `quality.inspection.view`, `.save`, `.edit` | See; record results and defects; start, pause, finish |
| `quality.inspection.approve` | Reopen an inspection, override a computed grade or verdict (with a reason) |
| `quality.disposition.view`, `.save`, `.cancel` | See, draft and submit, cancel a disposition |
| `quality.disposition.approve` | Approve or refuse a disposition, concessions included. The approval rule may add levels |
| `quality.standard.view`, `.save`, `.approve` | See, edit drafts, publish a version |
| `quality.scorecard.view`, `.print`, `.export` | The scorecard (group `report`) |

Rules checked on the server: the approver is not the person who captured the results or who submitted the disposition; the person who placed a hold is not the one who releases it, where the pack requires it; a standard is published by someone other than its last editor. Every result line records user, device and time. Photos go to `platform/files` ([ADR-0021](decisions/0021-file-storage-adapters.md)).

## 9. The supplier quality scorecard

**Read model:** `supplier_period_stat`, one row per tenant, supplier, item class and month (the business date of the lot result at the branch). It is a projection owned by quality's `infra/`, rebuilt from events, never edited.

| Column | Source |
| --- | --- |
| `lots_received` | `purchasing.goods_receipt_confirmed.v1` (lines, counted per lot) |
| `lots_inspected`, `lots_passed_first_time`, `lots_failed`, `lots_conceded` | `quality.lot_result_recorded.v1`, `quality.disposition_posted.v1` |
| `rejected_quantity` and its unit | `quality.disposition_posted.v1` (reject lines) |
| `defect_score_total` and `units_scored` | The measure the standard names as the headline (points per 100, defects per hundred) |
| First-pass yield | `lots_passed_first_time / lots_inspected`, computed on read |

**Rank formula and grades.** A weighted sum of the normalised measures (first-pass yield, headline defect score, reject rate, concessions), with weights and the A to D thresholds in the pack's `scorecard.json`, overridable per tenant in settings. It is a pure function in `core/quality/domain`, property-tested. Industry words ("points per 100 square yards") come from the measure's label, not from code.

**Consumption.** The scorecard screen reads `SupplierScorecard`. Export is CSV through `platform/files`. **Share with supplier** needs supplier sign-in, which the platform lacks, so it is a non-goal here. The executive and quality dashboards in `core/reporting` can read the same projection later.

## 10. Screens

Source: the quality screens of the approved screen design (page 3). The screens use `@loomtiq/ui` only (rule 9) and show the apparel pack's words through the translation catalogue. They are built first on an in-memory API behind the same contract (§12).

| Screen design | Lives in | Reads | Writes |
| --- | --- | --- | --- |
| **Inspector worklist** (kanban: requested, ready, in progress, awaiting decision; test-type tabs; overdue and concession-asked markers) | `core/quality/ui` | `InspectionWorklist` | `CreateInspectionRequest` (request material), `StartInspection`, `MarkRequestReady` |
| **Four-point capture** (rolls, defects by metre, points per 100, auto-save, finish lot, override with reason) on desktop and the tablet | Apparel module `fabric-inspection/ui`; the tablet version in `products/loomtiq/apps/mobile` | `InspectionRun` | `RecordDefect`, `VoidResultLine`, `FinishUnit`, `FinishInspection`, `OverrideLotResult` |
| **Generic capture** (characteristics and defects for any plan) | `core/quality/ui` | `InspectionRun` | The same capture commands |
| **Lot result and disposition** (verdict, averages, shade groups, per-roll tests, release, partial, hold, reject, concession, claim draft) | `core/quality/ui` | `LotResult`, inventory `HandlingUnitContents` | `SaveDisposition`, `SubmitDisposition`, `ApproveDisposition`, `GroupShades` |
| **Standards and sampling plans** (versioned, effective-dated, precedence, sampling table, pass rule, grades, publish) | `core/quality/ui` | `StandardList`, `StandardVersion`, `ResolveStandard`, `SamplingPlanList`, `SampleSizePreview` | `SaveStandardDraft`, `PublishStandard`, `SaveSamplingPlan` |
| **Supplier quality scorecard** | `core/quality/ui` | `SupplierScorecard` | None (export only) |

The "claim draft" button on the disposition screen publishes the disposition; the draft claim is purchasing's screen and is not designed here. The inventory "Hold" and "release" actions on the stock explorer for `awaiting_qc` stock open the quality disposition, not a free status change (§7.3).

## 11. Schema sketch (PostgreSQL, schema `quality`)

Every table has `tenant_id`, forced row-level security and the standard columns, and passes the two-tenant suite (rule 1). References to inventory, purchasing and master data are ids checked through their public APIs ([ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md)).

`inspection_request`, `inspection_request_unit`, `inspection_standard` (versioned), `standard_characteristic`, `sampling_plan`, `sampling_band`, `sampling_band_limit`, `inspection`, `inspection_unit`, `characteristic_result`, `defect_record`, `lot_result` (computed and override), `disposition`, `disposition_line`, `concession`, `defect_catalogue`, `disposition_reason`, `supplier_period_stat`, `processed_event` (consumer deduplication). Result, defect and disposition tables have no `UPDATE` or `DELETE` grant after they are finished or posted, except the `voided_at` columns.

## 12. Correctness

| ID | Invariant | Test |
| --- | --- | --- |
| Q1 | The same results always give the same unit and lot scores (determinism, no clock, no I/O) | Property tests on each method |
| Q2 | The sample selection for a request id is the same on replay | Property test |
| Q3 | A request exists for every `awaiting_qc` line received (nightly check: inventory stock in that reason with no open request) | Reconciliation job |
| Q4 | A posted disposition has exactly one inventory movement; replaying it with the same `commandId` changes nothing | Integration test |
| Q5 | The approver is never the capturer | Unit and integration test |
| Q6 | Stock never leaves `awaiting_qc` without a disposition | Integration test across the two modules |
| Q7 | A scorecard rebuilt from events equals the live projection | Integration test |

Also: the two-tenant suite on every table; acceptance suites for apparel (rolls, four-point, shade groups, partial release, concession) and paints (batch release, no core change).

## 13. Milestones

The order is the one used for inventory: contract first, screens on an in-memory API, then schema, commands and the read API. Each milestone ends with a demo and checks in CI.

> **Phase 1 (21 Dec 2026):** 4-point inspection is built first, as a slice through Q0 to Q6, in tasks FPI-01 to FPI-27 (#937). It leaves out sampling plans, tenant standards, `acceptance_count`, approvals, overrides and the scorecard ([ADR-0026 amendment](decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)). The milestones below keep that later scope.

| Milestone | Scope | Needs | Exit |
| --- | --- | --- | --- |
| **Q0 Contract and module** | Generate `core/quality` (INV-T01 generator). zod contracts in `@loomtiq/contracts`: request, standard, characteristic, sampling plan, result, defect, lot result, disposition, scorecard, the errors of §7.4, the commands and queries of §7 | Nothing | Contracts reviewed and merged. Screen lane can start |
| **Q1 Pure domain** | Sampling lookup and selection, `acceptance_count` and `characteristic_limits` methods, the registry, verdict and grade rules, the disposition state machine, the scorecard rank function. No database | Q0 | Properties Q1, Q2 pass; mutation score on scoring and state machine ≥ 80% |
| **Q2 Apparel pack and method** | Pack schemas owned by quality (`defects`, `sampling-plans`, `standards`, `disposition-reasons`, `scorecard`); the apparel data; the `four_point` method and `shade-bands` in the edition module; the pack check | Q1, ADR-0024 loading | The apparel golden data passes the pack check; four-point examples pass |
| **Q3 Screens on an in-memory API** | The five screens in the approved screen design and the generic capture, on an in-memory implementation of the §7 queries and commands with seeded sample data (neutral names) | Q0, Q1 (Q2 for four-point) | Each screen works end to end in the web app on the memory API. Stories and accessibility checks pass |
| **Q4 Schema** | Tables of §11 with RLS, migration, `processed_event`; the two-tenant suite | Docker or native PostgreSQL; the INV-T04 spike done | Migration checks and RLS checks pass |
| **Q5 Commands** | Request creation from the event, capture commands, `StartInspection` to `FinishInspection`, dispositions with approval, the call to inventory, the outbox events | Q4; inventory `ChangeStatus` (M1) and `RecordAttributeValue`; the `approvals` module and its design; the purchasing event | Q4–Q6 invariants pass; a received lot is released through the real inventory ledger |
| **Q6 Read API and scorecard** | The queries, the scorecard projection and its rebuild, nightly Q3 check; register the module in the API; the screens switch from memory to the API | Q5 | Screens run on the API; scorecard matches the golden data |
| **Q7 Floor and second industry** | The tablet four-point capture in the Expo app (offline queue); the paints standard and acceptance suite | Q6; the mobile kit | Paints passes with no core change |

Inventory's M3 item "quality hold and release" is split: inventory ships the status commands and the `awaiting_qc` rule (M1 and M3); quality ships the decision (Q5).

## 14. Open questions for the owner

| # | Question | Default if not answered |
| --- | --- | --- |
| 1 | May a person release `awaiting_qc` stock from the inventory screens with the plain `edit` right, or only through a quality disposition? | Only through a disposition. Inventory refuses the status change without a `dispositionId` |
| 2 | The `approvals` module is not designed yet. Quality waits for it, or ships first with a single `quality.disposition.approve` check and separation of duties, and moves to `approvals` later? | Wait; build Q0 to Q4 meanwhile |
| 3 | Is sharing a scorecard with the supplier out of the first release (it needs supplier sign-in and an ADR)? | Out. Export only |
| 4 | Is incoming inspection the whole first release? In-process and final inspection are possible in the model but not designed | Incoming and retest only |
| 5 | Who picks the sample rolls: the system after the goods receipt is confirmed (this design), or the clerk during unloading as the receiving screen in the approved screen design shows? | The system, after confirmation. The clerk's "inspection pick" flag becomes a hint on the receipt line |

## 15. Alternatives

See [ADR-0026](decisions/0026-quality-and-inspection.md): quality inside inventory, quality inside purchasing, four-point in core, scoring as JSON rules, a movement written by quality, a status flag on the lot.
