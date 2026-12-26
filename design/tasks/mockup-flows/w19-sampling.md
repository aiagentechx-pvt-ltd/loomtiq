# W19: Sampling plans, further inspection and photos of a defect

Tasks for ADR-0026, amendment of 25 Dec 2026 (S1 to S8), accepted 26 Dec 2026. They replace the outline of W19 in [waiting.md](waiting.md). Each task is opened as one issue, with the task id in its title; the issue is the plan. The rules for every task are in [the mockup flows plan](../../mockup-flows-plan.md).

Schema: QS8 is the only schema task. It takes the next quality turn now (0016 and 0017), ahead of QA3, MG16 and MG18 (see NOTES). `inspect_more` goes live last: QS23 comes after its guards QS20 to QS22.

| Id | Title | Module | Tag | Depends on | Review | Size |
| --- | --- | --- | --- | --- | --- | --- |
| QS1 | Contract: a standard's sampling plan, the sample on a run, taking a unit out, pieces checked | core/contracts | Phase 1 | none | RBP reads before merge | ~260 |
| QS2 | Contract: the tenant's sampling numbers | core/contracts | Phase 1 | none | RBP reads before merge | ~150 |
| QS3 | Contract: `inspect_more`, rounds, the follow-up request and photos on a defect | core/contracts | Phase 1 | none | RBP reads before merge | ~300 |
| QS4 | Sample sizes and the choice of units (pure functions) | core/quality | Phase 1 | QS1 | Usual review | ~380 |
| QS5 | Pack: the `sampling` block, the `sampling-tables` topic, unit removal reasons | core/quality | Phase 1 | QS1 | Usual review | ~330 |
| QS6 | The numbers a tenant may set over the plan, and their permissions | core/quality | Phase 1 | QS1, QS2 | RBP reads before merge | ~250 |
| QS7 | Pack check: the cross-file rules | tools/packs | Phase 1 | QS5 | Usual review | ~120 |
| QS8 | Schema: the sample, pieces checked, `inspect_more`, the narrowed source-line key | core/quality | Phase 1 | QS1, QS3 | RBP reads before merge | ~380 |
| QS9 | Attachments of many records in one statement | platform/files | Phase 1 | none | Usual review | ~140 |
| QS10 | Start picks and stores the sample | core/quality | Phase 1 | QS4, QS6, QS8 | Usual review | ~370 |
| QS11 | Start: units that receiving flagged join the sample | core/quality | Phase 1 | QS10 | Usual review | ~200 |
| QS12 | Start: the acceptance table end to end | core/quality | Phase 1 | QA1, QS5, QS10 | Usual review | ~380 |
| QS13 | Taking a unit out of the sample, with a reason | core/quality | Phase 1 | QS10 | Usual review | ~330 |
| QS14 | Capturing on a unit outside the sample adds it | core/quality | Phase 1 | QS10, QS13 | Usual review | ~220 |
| QS15 | The sample grows after a failed unit | core/quality | Phase 1 | QS10 | Usual review | ~320 |
| QS16 | Finishing an inspection needs the whole sample | core/quality | Phase 1 | QS10, QS15 | Usual review | ~250 |
| QS17 | Pieces: the target, the pieces checked, finishing by pieces | core/quality | Phase 1 | QS12, QS16 | Usual review | ~400 |
| QS18 | Reading a run with its sample | core/quality | Phase 1 | QS10, QS13 | Usual review | ~280 |
| QS19 | A follow-up request for the same stock | core/quality | Phase 1 | QS3, QS8 | RBP reads before merge | ~330 |
| QS20 | Start of a follow-up round | core/quality | Phase 1 | QS8, QS10, QS13, QS19 | Usual review | ~390 |
| QS21 | The lot result over every round, and the run's round fields | core/quality | Phase 1 | QS20, QS16 | Independent review, and RBP reads before merge | ~340 |
| QS22 | The release rule over the rounds | core/quality | Phase 1 | QS21 | Independent review, and RBP reads before merge | ~260 |
| QS23 | The decision `inspect_more` | core/quality | Phase 1 | QS19, QS20, QS22 | Independent review, and RBP reads before merge | ~360 |
| QS24 | The second person for a failed lot | core/quality | Phase 1 | QS23 | RBP reads before merge | ~300 |
| QS25 | A photo attached to a defect | core/quality | Phase 1 | QS3, QS9 | Usual review | ~300 |
| QS26 | Reading a defect photo | core/quality | Phase 1 | QS25 | Usual review | ~250 |
| QS27 | Host: the sampling topics, the plan on the standard, the removal reasons | products/loomtiq/apps/api | Phase 1 | QS5, QS13 | Usual review | ~300 |
| QS28 | Host: the tenant's sampling numbers (setting, routes, port) | products/loomtiq/apps/api | Phase 1 | QS2, QS6, QS10 | RBP reads before merge | ~380 |
| QS29 | Host: file storage for defect photos, and a demo role that can approve | products/loomtiq/apps/api | Phase 1 | QS6, QS26, QS24 | RBP reads before merge | ~150 |
| QS30 | Kit: marks along a length | platform/ui | Mockup | none | Usual review | ~220 |
| QS31 | 4-point page: the defects along the roll | products/loomtiq/modules/fabric-inspection | Mockup | QS30 | Usual review | ~220 |
| QS32 | Quality screens: the sample, and taking a unit out | core/quality (ui) | Phase 1 | QS1, QS13, QS18 | Usual review | ~370 |
| QS33 | 4-point capture: the sample in the unit picker | products/loomtiq/modules/fabric-inspection | Phase 1 | QS32 | Usual review | ~260 |
| QS34 | Characteristic capture: the sample in the unit list | core/quality (ui) | Phase 1 | QS32 | Usual review | ~200 |
| QS35 | Decision page: the sample figures | core/quality (ui) | Phase 1 | QS3, QS18 | Usual review | ~220 |
| QS36 | Decision page: "Hold and inspect more" | core/quality (ui) | Phase 1 | QS23, QS21, QS35, QS24 | Usual review | ~380 |
| QS37 | Worklist and start for a follow-up round | core/quality (ui) | Phase 1 | QS3, QS20 | Usual review | ~250 |
| QS38 | Quality screens: photos on a defect | core/quality (ui) | Phase 1 | QS3, QS25, QS26 | Usual review | ~330 |
| QS39 | 4-point capture: the photo on a defect | products/loomtiq/modules/fabric-inspection | Phase 1 | QS33, QS38 | Usual review | ~260 |
| QS40 | Standards page: the sampling part | core/quality (ui) | Mockup | QA9, QS27, QS28 | Usual review | ~340 |
| QS41 | Standards page: change the tenant's numbers | core/quality (ui) | Mockup | QS40, QS28 | Usual review | ~350 |
| QS42 | Web: approval, photos and the follow-up link reach the decision and capture pages | products/loomtiq/apps/web | Phase 1 | QS36, QS39 | Usual review | ~170 |
| QS43 | Web: sampling numbers reach the standards page | products/loomtiq/apps/web | Mockup | QS41, QA10 | Usual review | ~120 |

Tag note: W19 is Phase 1 as a whole (P07, P11, P11a). The two drawings (QS30, QS31), the standards page (QS40, QS41) and its web wiring (QS43) are mockup parts, as QA9 and QA10 are. No Phase 1 task depends on one of them.

## QS1: Contract: a standard's sampling plan, the sample on a run, taking a unit out, pieces checked

Part of W19 (ADR-0026, amendment of 25 Dec 2026: S1, S2, S4, S7).

**RBP reads before merge.** Every contract does.

**Why.** The amendment lets a pack standard carry a sampling plan, has the system pick the sample when an inspection starts, lets an inspector take a unit out with a reason, and counts pieces for a plan on pieces. The screens and the commands both need the shapes first, and an old server and an old client must keep working (rule 11).

**Goal:** `core/contracts` holds the shape of a sampling plan, of the sample on an inspection run, of the command that takes a unit out, and of the pieces checked on a unit, with every new field optional or defaulted.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/quality-sampling.ts` (new), `core/contracts/src/quality-inspection.ts` (standard gets `sampling` and `samplingTable`; setup gets `unitRemovalReasons`), `core/contracts/src/quality-capture.ts` (unit view, run, `finishUnitSchema`, the remove command, `sampleErrors`), `core/contracts/src/index.ts`, `core/contracts/tests/quality-sampling.spec.ts` (new), `core/contracts/tests/quality-inspection.spec.ts`, `core/contracts/tests/quality-capture.spec.ts`.
**Copy this:** `core/contracts/src/quality-standard-limits.ts` for the layout, and `core/contracts/tests/quality-standard-limits.spec.ts` for the tests.

**Acceptance tests (unit)**
- TC1 Given a plan with method `percentage`, when it is parsed, then it needs `percentage` and `minimum` and refuses `fixedCount` and `tableCode`; `fixed` needs `fixedCount`; `acceptance_table` needs `tableCode`; `all` takes none of them. Each refusal names the field.
- TC2 Given a plan with basis `pieces` and selection `systematic`, when it is parsed, then it is refused at `selection`; `pieces` is allowed only with `manual`.
- TC3 Given `percentage: 10` as a JSON number, when it is parsed, then it is refused; `"10"` parses. A percentage of `"0"` or `"100.5"` is refused. `onUnitFail.action` `raise` needs `raisedPercentage`; `none` and `all` refuse it.
- TC4 Given a standard and a setup read from an older server (no `sampling`, no `samplingTable`, no `unitRemovalReasons`), when it is parsed, then they parse with `null`, `null` and `[]`.
- TC5 Given a run from an older server, when it is parsed, then it parses: each unit has `sampleOrigin` null, `removal` null, `piecesChecked` null and `lotCode` null, and the run has `sample` null.
- TC6 Given a run whose sample says `skipped: true`, when it is parsed, then `targetSize` and `lots` may be empty; given one that does not skip, then `targetSize` is at least 1.
- TC7 Given `removeSampleUnitSchema` without `commandId`, `inspectionUnitId` or `reasonCode`, when it is parsed, then it is refused naming the field; its result has a nullable `replacementUnitId`.
- TC8 Given `finishUnitSchema` without `piecesChecked`, when it is parsed, then it parses (an old retry keeps its fingerprint). `piecesChecked` of `0` or `1.5` is refused.

**Out of scope:** the tenant's numbers, `inspect_more` and rounds, photos (each has its own contract task), any code of core/quality, and the pack file shapes (the pack task imports `samplingPlanSchema` rather than writing the rules again).
**Depends on:** none.
**Size:** about 260 lines.
**Recorded defaults:**
- New file `quality-sampling.ts` exports `samplingMethods` (`all`, `fixed`, `percentage`, `acceptance_table`), `samplingBases` (`units`, `pieces`), `samplingSelections` (`systematic`, `random`, `manual`), `onUnitFailActions` (`none`, `raise`, `all`), `sampleOrigins` (`plan`, `flag`, `failed_unit`, `inspector`) and `samplingPlanSchema`: `{ method, basis, selection, percentage?, minimum?, maximum?, fixedCount?, tableCode?, flaggedUnitsJoin: boolean, onUnitFail: { action, raisedPercentage? } }`. `percentage` and `raisedPercentage` are decimal strings above 0 and at most 100; `minimum`, `maximum` and `fixedCount` are whole numbers from 1; `maximum` is not below `minimum`.
- `samplingTable` on a standard (read only): `{ code, label, classCodes: string[], bands: [{ lotSizeFrom, lotSizeTo (null: no upper end), sampleSize, accept: Record<classCode, int>, reject: Record<classCode, int> }] }`, nullable with default null.
- The sample on a run: `sample: { method, basis, selection, targetSize, lotSize, unitsInSample, unitsFinished, piecesChecked, raised, skipped, lots: [{ lotCode (nullable), lotSize, targetSize }] }`, nullable with default null. `skipped` is true when the plan was skipped because the request has no handling units; the run says so (S2).
- Unit view gains `lotCode` (the lot of the unit's stock key; null when not stated), `sampleOrigin` (nullable), `removal` (`{ reasonCode, reason, recordedBy, recordedAt }`, nullable) and `piecesChecked` (nullable), all with default null.
- `unitRemovalReasons` on the setup is `[{ code, label }]`, default `[]`. The removal command is `{ commandId, inspectionUnitId, reasonCode }`, path `/v1/quality/inspection-units/{inspectionUnitId}/sample-removal`. The reason is a code from the pack, never free text.
- Counts of units and pieces are whole numbers, as `unitCount` is; a lot quantity stays a decimal string. `piecesChecked` on `finishUnitSchema` is `.optional()`, never `.default` (rule 11).
- `sampleErrors` (code, message): `unit_has_result`, `unit_joined_by_rule`, `unit_not_in_sample`, `unit_removed_from_sample`, `removal_reason_unknown`, `sample_not_finished`, `pieces_checked_required`, `pieces_checked_not_allowed`, `pieces_checked_too_many`, `sample_pieces_short`, `sampling_table_has_no_band`, `pieces_basis_needs_count_unit`.

## QS2: Contract: the tenant's sampling numbers

Part of W19 (S1: the tenant's numbers over the pack's values).

**RBP reads before merge.** Every contract does.

**Why.** The amendment lets a tenant set the numbers of a plan (the percentage, the minimum, the maximum, the fixed count, the higher percentage of S5 and the switch of S3) as it sets the three point limits. The host's routes and the standards page need one shape for reading, setting and clearing them.

**Goal:** `core/contracts` holds the read, set and clear shapes of a tenant's sampling numbers for one standard, in the form of the point limits.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/quality-sampling-numbers.ts` (new), `core/contracts/src/index.ts`, `core/contracts/tests/quality-sampling-numbers.spec.ts` (new).
**Copy this:** `core/contracts/src/quality-standard-limits.ts` and `core/contracts/tests/quality-standard-limits.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a set command with `numbers: { percentage: "15", minimum: 5 }` and `version: null`, when it is parsed, then it parses; `commandId` is required and a `validFrom` is a plain date.
- TC2 Given `numbers` that is empty, when it is parsed, then it is refused: "Set at least one number."
- TC3 Given `percentage: 15` as a JSON number, or `"0"`, or `"101"`, when it is parsed, then each is refused naming `numbers.percentage`; `minimum: 0` and `maximum: 1.5` are refused.
- TC4 Given `flaggedUnitsJoin: true` and `fixedCount: 3`, when it is parsed, then both parse; the switch is a boolean, never a string.
- TC5 Given a read of a standard, when it is parsed, then it has the pack's numbers, `asOf`, the current change and the planned change (each nullable), as the limits read has.
- TC6 Given a clear command without `version`, when it is parsed, then it is refused naming `version`.

**Out of scope:** the host setting and routes, the rule that the numbers fit the pack's plan, screens (each has its own task).
**Depends on:** none.
**Size:** about 150 lines.
**Recorded defaults:**
- Paths: `/v1/quality/sampling-numbers` (list), `/v1/quality/sampling-numbers/{standardCode}` (read, set), `/v1/quality/sampling-numbers/{standardCode}/clear`.
- `samplingNumbersSchema` has these optional keys: `percentage` and `raisedPercentage` (decimal strings above 0 and at most 100), `minimum`, `maximum`, `fixedCount` (whole numbers from 1), `flaggedUnitsJoin` (boolean). A key left out keeps the pack's value, as a limit left out does.
- The list read gives for each standard that has a plan: `standardCode`, `label`, `method`, `packNumbers` (the same keys, the ones the pack's plan has). All numbers change together and are versioned together, as the limits are.
- The method, the basis and the selection are not settable and are not in the shape.

## QS3: Contract: `inspect_more`, rounds, the follow-up request and photos on a defect

Part of W19 (S5 by hand, S6, S8).

**RBP reads before merge.** Every contract does.

**Why.** The decision gets one more action, `inspect_more`, with the number of further units. It creates a new request that follows the first (`previousRequestId`), so the run, the worklist and the decision result need to say which round they are and where the follow-up is. A finished inspection does not open again (D3), so a round is always a new request. A defect line may also hold up to five photos, attached through `platform/files` as the gate and the goods receipt attach theirs; the command needs the file ids, the run needs to show them, and the screen needs the address a photo is read from.

**Goal:** `core/contracts` has a decision schema for `inspect_more` with `furtherUnits`, the follow-up request id in the decision result, the round of a run and of a worklist row, the errors of the new refusals, and the photo ids of a defect with the photo route.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/quality-result.ts` (`inspectMoreAction`, `inspectMoreDecisionSchema`, `followUpRequestId`, errors), `core/contracts/src/quality-inspection.ts` (`inspectionErrors.standardFixedByRound`), `core/contracts/src/quality-capture.ts` (run `round`, `furtherUnits`, `lotResult.rounds`, unit `earlierResult`, `captureErrors.unitJudgedEarlier`, `recordDefectSchema.photoFileIds`, `defectLineSchema.photoFileIds`, `capturePaths.defectPhoto`), `core/contracts/src/quality-request.ts` (worklist row `previousRequestId` and `round`, `qualityLimits.defectPhotosMax`), `core/contracts/src/index.ts`, `core/contracts/tests/quality-result.spec.ts`, `core/contracts/tests/quality-capture.spec.ts`, `core/contracts/tests/quality-request.spec.ts`.
**Copy this:** how `adjust` is in `core/contracts/src/quality-result.ts` and `core/contracts/tests/quality-result.spec.ts`; for the photos, `photoFileIds` and `photosPerReceiptMax` in `core/contracts/src/purchasing-commands.ts` and `core/contracts/src/purchasing-read.ts`.

**Acceptance tests (unit)**
- TC1 Given a body with `action: 'inspect_more'` and `furtherUnits: 5`, when it is parsed with `inspectMoreDecisionSchema`, then it parses; without `furtherUnits`, or with `0`, `-1` or `2.5`, it is refused naming `furtherUnits`.
- TC2 Given a body with `action: 'inspect_more'`, when it is parsed with the existing `decideDispositionSchema`, then it is refused at `action`: the existing schema and its callers are unchanged, so no code that indexes the stock targets by action can meet the new value.
- TC3 Given `dispositionActions` and `storedDispositionActions`, when they are read, then they are unchanged (`release`, `reject`, `adjust`, and `partial_release` stored), so `db:migrate:check` stays green until the schema task.
- TC4 Given a decision body from before this change, when it is parsed, then it keeps its shape, so an old retry keeps its fingerprint.
- TC5 Given a decision result from an older server, when it is parsed, then `followUpRequestId` is null.
- TC6 Given a run from an older server, when it is parsed, then `round` is 1, `furtherUnits` null, `lotResult.rounds` 1 and each unit's `earlierResult` null.
- TC7 Given a worklist row without `previousRequestId` and `round`, when it is parsed, then it parses.
- TC8 Given a defect body with five photo file ids, when it is parsed, then it parses; with six, or with one id twice, or an id that is not a uuid, it is refused naming `photoFileIds`.
- TC9 Given a defect body from before this change, when it is parsed, then no `photoFileIds` key appears in the parsed object (an absent field stays absent: a default would change the fingerprint of an old retry).
- TC10 Given a defect line from an older server, when it is parsed, then `photoFileIds` is `[]`; and `capturePaths.defectPhoto` reads `/v1/quality/inspection-units/{inspectionUnitId}/defects/{lineId}/photos/{fileId}`.

**Out of scope:** the schema, the commands that decide and start a round, attaching and reading the files, the screens (each has its own task), a photo of a unit that has no defect (S8 leaves it out), changing the photos of a recorded defect.
**Depends on:** none.
**Size:** about 300 lines.
**Recorded defaults:**
- `inspectMoreAction = 'inspect_more'`. `inspectMoreDecisionSchema` is `{ commandId, requestId, expectedRequestVersion, action: 'inspect_more', furtherUnits, reason (nullable, default null) }`; it is a new schema, so its default is not a change to an existing command. It has no `unitActions`: more units are asked for the whole request. The decide command that takes either schema is built by the decision task.
- `furtherUnits` is a whole number from 1 for the whole request: one pool of units, never a number for each lot.
- New errors in `qualityDecisionErrors`: `inspect_more_all_units_inspected`, `inspect_more_needs_finished_inspection`, `second_person_needed` (message: "A lot that failed needs a second person who captured none of its results."), `further_units_too_many`. In `inspectionErrors`: `standard_fixed_by_round`. In `captureErrors`: `unit_judged_in_earlier_round`.
- Run: `round` (default 1), `furtherUnits` (nullable, default null), `lotResult.rounds` (default 1); a unit view's `earlierResult` is `{ round, verdict }` or null. Worklist row: `previousRequestId` and `round`, both optional (absent from an older server). Counts of units are whole numbers, as `unitCount` is.
- `recordDefectSchema.photoFileIds` is `.optional()`, never `.default`: a default is added to the parsed command and changes its hash (rule 11); the application reads `?? []`. The read side (`defectLineSchema`) has the default.
- `qualityLimits.defectPhotosMax` is 5, the record's product-wide Q7 value, held in the contract as `photosPerReceiptMax` is. The size limit of one file is the host's upload policy, the same as a gate photo.

## QS4: Sample sizes and the choice of units (pure functions)

Part of W19 (S2, S4, S5).

**Usual review.**

**Why.** S2 says the sample is chosen by pure functions with property tests, with a generator seeded by the request id, so a retry picks the same units. The same functions size a plan from a lot size (S1), grow a sample after a failed unit (S5) and pick the next unit when one is taken out (S4). They must not depend on the database, the clock or `Math.random`.

**Goal:** `core/quality/domain/sampling` can say how many units a plan takes from a lot, pick them deterministically, work out the raised size, and pick a replacement.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged by the sampling-plan contract task (`samplingPlanSchema` and its types).
**Generator:** none.
**Files:** `core/quality/domain/sampling/seeded-random.ts` (new), `sample-size.ts` (new), `pick-units.ts` (new), `sampling-snapshot.ts` (new), `index.ts` (new), `core/quality/domain/index.ts`, `core/quality/tests/sample-size.spec.ts` (new), `core/quality/tests/pick-units.spec.ts` (new), `core/quality/tests/module-boundary.spec.ts`.
**Copy this:** `core/quality/domain/scoring/characteristic-figure.ts` for pure decimal work, and `core/quality/tests/characteristic-limits-method.spec.ts` for the test layout; property tests use `fast-check`, as `core/integration/tests/unit-decimals.spec.ts` does.

**Acceptance tests (unit and property)**
- TC1 Given 10 percent of a lot of 40 units, when it is called, then the size is 4; 30 percent gives 12; 10 percent of 41 gives 5 (rounded up); `"12.5"` percent of 8 gives exactly 1.
- TC2 Given a minimum of 3 and 10 percent of 20 units, when it is called, then 3; a maximum of 5 and 50 percent of 40, then 5; a minimum of 9 on a lot of 4, then 4 (never above the lot).
- TC3 Given `fixed` with count 3 on 2 units, when it is called, then 2; `all` on 40, then 40; an `acceptance_table` row with sample size 8 on 5 units, then 5.
- TC4 Given the raised size, when it is called, then `raise` at "30" gives 12 on 40 units with a minimum of 4 and no maximum; `all` gives the lot size; `none` gives the size unchanged.
- TC5 Given 40 units in order and a count of 4, when it is called, then `systematic` returns 4 units whose positions are the same distance apart (10), and the same input always returns the same units; with a fixed seed text the first position is the value the fixture states.
- TC6 Given any pool of n units and any count k, when it is called, then (property) `systematic` and `random` return exactly min(k, n) distinct units of the pool, none of the units to exclude, sorted by position, and the same seed returns the same units.
- TC7 Given a pool where the units to exclude leave fewer than k, when it is called, then all that remain are returned.
- TC8 Given one unit taken out, when it is called, then `systematic` replaces it with the next unit by position that is neither in the sample nor taken out (the first position after the last, wrapping); `random` draws from the units left with the seed `<seed>:replace:<number of removals so far>`; with none left it returns null.
- TC9 Given the boundary spec scans `domain/sampling`, when it runs, then no file contains `Math.random` or `Date` and none imports another module (a case added to `core/quality/tests/module-boundary.spec.ts`).
- TC10 Given a stored sampling snapshot, when it is called, then `canonicalParams` writes it with sorted keys and its schema reads it back unchanged.

**Out of scope:** reading plans from a pack, the tenant's numbers, storing anything, deciding which units are flagged (each has its own task).
**Depends on:** QS1.
**Size:** about 380 lines.
**Recorded defaults:**
- Size of a `percentage` plan: `lotSize × percentage ÷ 100` in exact decimals (`parseDecimal` and its `times`, `div`, `ceil`; never a JavaScript number), rounded up, then raised to the minimum, then cut to the maximum when there is one, then cut to the lot size. The mockup's 40 rolls at 10 percent is 4 and at 30 percent is 12. `design/quality-design.md` §4.3 says "rounded up, with a minimum and an optional maximum" and states nothing else.
- `fixed` is the count, cut to the lot size. `all` is the lot size. A table row's size is cut to the lot size.
- A unit's place is its `position` in the inspection (units are ordered by label at Start). `systematic`: step is the whole part of (pool size ÷ count), at least 1; the first place is a seeded whole number from 0 to step minus 1; the units are those at first, first + step, and so on. `random`: a partial shuffle of the pool by the seeded generator. The result is always sorted by position. The design says only "ordered by code and chosen with a generator seeded by the request id"; the rest is decided here.
- The generator is written in the domain: a 32-bit hash of the seed text (xmur3) feeding mulberry32. No new dependency.
- The seed text is `<requestId>:<lotCode, or empty when the lot is not stated>`. A growth pick uses `<seed>:raise`.
- The snapshot is the stored plan after the tenant's numbers: `{ plan, round, furtherUnits, skipped, lots: [{ lotCode, lotSize, targetSize }], tableRow }`; `plan` is null for a follow-up round of an inspection that had no plan (read as a manual count). Its zod schema lives here.
- The pick works on the stored `position` of each unit, never on its label: the label order at Start uses `localeCompare`, which depends on the server's locale data.

## QS5: Pack: the `sampling` block, the `sampling-tables` topic, unit removal reasons

Part of W19 (S1, S4, S7). Pack tasks add the schema support and the check only: the apparel standard gets no plan (Q9).

**Usual review.**

**Why.** A standard in `quality/standards.json` may carry a `sampling` block, an industry's published tables are pack data in a new topic `quality/sampling-tables.json`, and the reasons for taking a unit out are pack words. The pack schema must refuse a plan that cannot work, so a bad pack stops the host at start and the pack check in CI.

**Goal:** `core/quality` reads and checks the `sampling` block of a standard, the new topic and the removal reasons, and `checkQualityPack` finds the rules that need two files.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged by the sampling-plan contract task (the plan's field names).
**Generator:** none.
**Files:** `core/quality/domain/pack/sampling-pack.ts` (new: the table topic and the plan block), `core/quality/domain/pack/standards-pack.ts` (optional `sampling`), `core/quality/domain/pack/defects-pack.ts` (optional `unitRemovalReasons`), `core/quality/domain/pack/index.ts` (`qualityPackTopics['sampling-tables']`, `checkQualityPack(standards, defects, tables)`), `core/quality/index.ts`, `core/quality/tests/sampling-pack.spec.ts` (new), `core/quality/tests/quality-pack.spec.ts`.
**Copy this:** `core/quality/domain/pack/standards-pack.ts` and `core/quality/tests/quality-pack.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a standard with no `sampling`, when it is parsed, then it parses and nothing changes: standards that have no plan work as today.
- TC2 Given a `sampling` block with the rules of the contract, which the pack schema takes from `samplingPlanSchema` (a `percentage` plan has `percentage` and `minimum`; `pieces` only with `manual`; `raise` has `raisedPercentage`), when it is parsed, then each broken rule is a problem naming the standard's index and the field.
- TC3 Given a table topic with two tables, each with bands, when it is parsed, then it parses; a table with no band, a band whose `lotSizeTo` is below its `lotSizeFrom`, bands that overlap or leave a gap, or a first band that does not start at 1, is refused naming the table code and the band.
- TC4 Given a band whose `accept` number is not below its `reject` number, or whose class codes differ from the other bands of the table, when it is parsed, then it is refused naming the table, the band and the class code.
- TC5 Given `checkQualityPack(standards, defects, tables)`, when it is parsed, then a standard that names `tableCode` `table_a` with no such table is a problem in `standards.json` naming the code; a standard with method `acceptance_table` whose `scoringMethodKey` is not `acceptance_count` is a problem; a table class code that the defects topic does not list as a severity class is a problem in `sampling-tables.json`.
- TC6 Given no `sampling-tables.json` at all (`tables` undefined) and no standard that needs one, when it is parsed, then `checkQualityPack` reports nothing: a pack without the file still passes.
- TC7 Given `unitRemovalReasons` with a repeated code, when it is parsed, then it is a problem naming the code; a pack without the field has `[]`.
- TC8 Given the existing apparel standards file, when it is parsed, then it still passes the check unchanged.

**Out of scope:** the host loading the files and resolving words, the CI tool calling the cross-check, any plan in the apparel pack (Q9), the numbers themselves for a client.
**Depends on:** QS1.
**Size:** about 330 lines.
**Recorded defaults:**
- A band is `{ lotSizeFrom, lotSizeTo (null: open), sampleSize, classes: { <classCode>: { accept, reject } } }`; a table is `{ code, labelKey, bands }`; the topic is `{ tables: [...] }`. Accept and reject numbers are whole numbers; accept is below reject.
- The block's field names are those of `samplingPlanSchema` in the contract.
- `unitRemovalReasons` lives in the `defects` topic as `[{ code, labelKey }]` (the topic is the catalogue of what an inspector may choose from, and the setup read already serves it). A tenant whose pack lists none cannot take a unit out (the take-out command refuses with `removal_reason_unknown`).
- "Hold lot" on a failed unit (drawn on INS-Standards, not in S5) is not an `onUnitFail` action here. The actions are `none`, `raise` and `all`.
- Cross-file problems are reported as `{ file, path, message }` like the others; `QualityPackProblem.file` also lists `sampling-tables.json`.
- The `sampling` block of a standard is the contract's `samplingPlanSchema`, imported; its issues are mapped to pack problems naming the standard and the field. The rules are not written twice.

## QS6: The numbers a tenant may set over the plan, and their permissions

Part of W19 (S1: "a tenant may set the plan's numbers").

**RBP reads before merge.** It adds permissions.

**Why.** The point limits have a `settableLimits` object on the scoring method: the host builds a setting from it, and Start puts the tenant's limits over the pack's. The plan's numbers need the same: a pure object that reads the pack's numbers, says what is wrong with a tenant's set, and applies it. They also need their own permissions (S1: "a quality permission of their own").

**Goal:** `core/quality` has `settableSamplingNumbers` (read, `problemsWith`, `apply`) for a plan, and the permissions `quality.sampling-plan.view` and `quality.sampling-plan.edit`.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged by the sampling-plan and sampling-numbers contract tasks (the plan and the numbers).
**Generator:** none.
**Files:** `core/quality/domain/sampling/settable-numbers.ts` (new), `core/quality/domain/sampling/index.ts` (made by the sampling-functions task), `core/quality/domain/permissions.ts` (`samplingPlanView`, `samplingPlanEdit`, and the `permissions` list), `core/quality/index.ts`, `core/quality/tests/settable-numbers.spec.ts` (new), `core/quality/tests/permissions.spec.ts`, `core/quality/tests/route-permissions.spec.ts`.
**Copy this:** `SettableLimits` in `core/quality/domain/scoring/method.ts`, `core/quality/domain/scoring/characteristic-limits-method.ts` (its `settableLimits`), and `standardLimitView` and `standardLimitEdit` in `core/quality/domain/permissions.ts`.

**Acceptance tests (unit)**
- TC1 Given a plan `percentage` with percentage 10, minimum 4 and no maximum, when it is checked, then `read` returns exactly those numbers, and only the keys the plan has.
- TC2 Given a tenant's `{ percentage: "15" }`, when it is checked, then `apply` returns the plan with 15 in place and everything else unchanged; a key the tenant left out keeps the pack's value.
- TC3 Given a tenant's `{ fixedCount: 3 }` on a `percentage` plan, when it is checked, then `problemsWith` names `fixedCount`: "This plan has no fixed count."
- TC4 Given a tenant's `{ maximum: 3 }` on a plan with minimum 4, when it is checked, then `problemsWith` names `maximum`; a tenant's `{ minimum: 6 }` on a plan with maximum 5 names `minimum`.
- TC5 Given `raisedPercentage` for a plan whose `onUnitFail.action` is `none`, when it is checked, then it is a problem naming `raisedPercentage`; `flaggedUnitsJoin` is allowed on any plan.
- TC6 Given a plan with method `all` or `acceptance_table`, then no number but `flaggedUnitsJoin` (and `raisedPercentage` when it raises) can be set.
- TC7 Given the two permissions, when it is checked, then they are `quality.sampling-plan.view` and `quality.sampling-plan.edit`, group `setup`, in the `permissions` list, and the route-permission test lists them for the host's routes.

**Out of scope:** the host setting, routes and port, reading the numbers at Start, screens (each has its own task).
**Depends on:** QS1, QS2.
**Size:** about 250 lines.
**Recorded defaults:** the settable keys are `percentage`, `minimum`, `maximum`, `fixedCount`, `raisedPercentage` and `flaggedUnitsJoin` (S1). The method, the basis and the selection are never settable. `apply` returns a new plan and never changes its input. The check of a tenant's set runs again at Start, as the limits' does, because a new pack version may no longer fit.

## QS7: Pack check: the cross-file rules

Part of W19 (S7, and the pack check named in the amendment's Consequences).

**Usual review.**

**Why.** `tools/packs/check-packs.mjs` parses each topic file against its schema and never calls `checkQualityPack`, so a standard that names a table that does not exist passes CI and stops only the host at start. The amendment says the pack check learns the topic and the `sampling` block.

**Goal:** The pack check runs the quality cross-file rules for every pack that has quality files, and a pack without `sampling-tables.json` still passes.
**Module:** tools/packs. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `tools/packs/check-packs.mjs`, `tools/packs/check-packs.test.mjs`.
**Copy this:** how `itemClassCheck` (master data's own check) is loaded and called in `tools/packs/check-packs.mjs`.

**Acceptance tests (unit)**
- TC1 Given a pack fixture whose standard names `tableCode` `table_a` with no `sampling-tables.json`, when the check runs, then the check fails naming `quality/standards.json` and the code.
- TC2 Given a fixture whose table lists a class code the `defects.json` does not have, when the check runs, then it fails naming `quality/sampling-tables.json`.
- TC3 Given a fixture with a valid plan, a table and a standard on `acceptance_count`, when the check runs, then the check passes.
- TC4 Given the paints pack, which has `defects.json` and no `standards.json`, and the apparel pack, which has no `sampling-tables.json`, when the check runs, then both still pass.
- TC5 Given a fixture with `sampling-tables.json` that no standard uses, when the check runs, then the check passes: an unused table is allowed, and the test pins it.

**Out of scope:** the schema rules inside one file, the host load, any pack data (each has its own task or is not planned).
**Depends on:** QS5.
**Size:** about 120 lines.
**Recorded defaults:** the tool calls `checkQualityPack` through the same vite server and `moduleEntries` mechanism it already uses for `checkMasterDataPack`. A pack that has `standards.json` but no `defects.json` is not checked across files (the host already refuses it). An unused table is not an error.

## QS8: Schema: the sample, pieces checked, `inspect_more`, the narrowed source-line key

Part of W19 (S2, S4, S5, S7; the amendment's Consequences: "One migration does this").

**RBP reads before merge.** Every schema change does.

**Why.** The sample is stored with the inspection, one row per unit, with where it came from, and a unit taken out is a new row, never a delete (rows are append-only, D3): one event table holds both, so the amendment's one new table stays one. The pieces checked are stored on the inspection unit. `inspect_more` is a stored disposition action, so both action checks change, as migration 0014 changed them for `adjust`. A follow-up keeps the source document of the request it follows, so the unique key on a source line must allow a second request there, without losing the index the receipt reads rely on.

**Goal:** One quality schema turn (the next one, ahead of the mockup plan's) adds the append-only sample table, the columns, the new action value in both checks, and the key changes, with the isolation tests.
**Module:** core/quality. **Schema journal:** one turn, two migration files: `0016` (table, columns, checks, keys) and `0017` (the row-level security of the new table, as 0010 and 0011 are). The mockup plan's QA3, MG16 and MG18 take the numbers after these.
**Contract:** merged by the sampling-plan contract task (the origins) and the further-inspection contract task (`inspectMoreAction`, which this task adds to the stored lists).
**Generator:** `migration`.
**Files:** `core/quality/infra/schema.ts` (the table, `inspection.samplingSnapshot`, `inspectionUnit.piecesChecked`, a unique key on `inspection_unit`, `disposition.furtherUnits`, the two checks, the two source-line indexes), `core/quality/infra/migrations/0016_sampling_and_follow_up.sql` (new, generated) and `core/quality/infra/migrations/0017_sampling_rls.sql` (new, generated) with their `meta` snapshots and the journal, `core/quality/infra/migration.json` (the table is append-only), `core/quality/tests/integration/sampling-table.integration.spec.ts` (new), `core/quality/tests/integration/inspection-tables.integration.spec.ts`.
**Copy this:** `core/quality/infra/migrations/0010_receipt_result.sql` and `core/quality/infra/migrations/0011_receipt_result_rls.sql`, `receiptResult` in `core/quality/infra/result-schema.ts`, and `core/quality/tests/integration/receipt-result.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given tenants A and B, when each reads and writes `inspection_sample_unit`, then the table passes the two-tenant suite (`defineTenantIsolation`) and the append-only suite (`defineAppendOnlyTenantIsolation`): the app role cannot update or delete a row.
- TC2 Given a row with `entry` `joined`, when it is inserted, then it needs `origin` (`plan`, `flag`, `failed_unit` or `inspector`) and refuses a `reason_code`; a `joined` row with no origin, or with another origin value, is refused by the checks.
- TC3 Given a row with `entry` `taken_out`, when it is inserted, then it needs `reason_code` and `removed_by_name` and has no `origin`; a second `joined` or a second `taken_out` row for one unit is refused by the unique key on (tenant, inspection unit, entry).
- TC4 Given a row naming an inspection unit of another inspection, when it is inserted, then it is refused by the composite foreign key on (tenant, branch, inspection, unit), which rests on the new unique key `(tenant_id, branch_id, inspection_id, id)` of `inspection_unit`.
- TC5 Given the checks on `disposition.action` and `disposition_line.action`, when `inspect_more` is inserted, then it is accepted, `release`, `reject`, `adjust` and (for the disposition) `partial_release` still are, and an unknown value is refused.
- TC6 Given `disposition.further_units`, when a row is inserted, then it is null or at least 1, and a check refuses `inspect_more` with a null count and any other action with a count.
- TC7 Given two requests with the same source line, when the second is inserted, then it is refused when neither names a previous request, and allowed when it does; a request with no source line is unaffected.
- TC8 Given a query by source module, type and id (the receipt reads), when it runs, then a plain index on those columns serves it, because it does not state `previous_request_id is null`.
- TC9 Given `inspection.sampling_snapshot` and `inspection_unit.pieces_checked`, when existing rows are read, then both are null, and `pieces_checked` below 1 is refused.
- TC10 Given the migrations, when `pnpm db:migrate:check` and `pnpm db:rls:check` run, then both pass.

**Out of scope:** every command that writes this table, the command that decides `inspect_more` (nothing can store that action until the decision task: the contract's decide schema does not accept it), any change to `dispositionActions` in the contract.
**Depends on:** QS1, QS3.
**Size:** about 380 lines, mostly the integration tests.
**Recorded defaults:**
- `inspection_sample_unit`: standard columns, branch scope, `inspection_id`, `inspection_unit_id`, `entry` (`joined` or `taken_out`), `origin` (null for a removal), `lot_code` (text, null when the lot is not stated), `reason_code` and `removed_by_name` (null for a join). Readers take "joined and not taken out". Forced row-level security; listed in `migration.json`.
- `inspection.sampling_snapshot` is `text` holding canonical JSON (D4), null for an inspection with no plan. It is a column of its own because `characteristic_limits` parameters have a strict schema, so a plan stored inside them would be refused at scoring. `inspection_unit.pieces_checked` is an integer written once, in the update that marks the unit finished (the one writer `result-repository` already has). `disposition.further_units` is written once with the decision; the follow-up's Start reads it from the disposition of the request it follows. These three columns are not named in the record's Consequences; they are the tech lead's reading of "the pieces checked on an inspection unit" and of what a follow-up needs.
- Source-line keys: the unique index `inspection_request_source_line_uidx` becomes unique on (tenant, source module, type, id, line) where `source_line_id is not null and previous_request_id is null`, and a plain index on (tenant, source module, type, id) where `source_line_id is not null` is added for `findReceiptReleases` and the receipt screens.
- `schema.ts` builds the two checks from `[...storedDispositionActions, inspectMoreAction]` and `[...dispositionActions, inspectMoreAction]`, so the contract constants stay as the contract task leaves them.

## QS9: Attachments of many records in one statement

Part of W19 (S8). The run reads the photos of every defect line it shows; one statement for each defect would be a query in a loop (R23).

**Usual review.**

**Why.** `listRecordAttachments` reads the attachments of one record. A run shows many defect lines, each with up to five photos, so quality needs the attachments of all of them at once.

**Goal:** `platform/files` can list the attachments of many records of one module and entity in one statement, grouped by record id.
**Module:** platform/files. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `platform/files/infra/repository.ts` (`listForRecords`), `platform/files/src/application/attachments.ts` (`listAttachmentsOfRecords`), `platform/files/src/index.ts`, `platform/files/tests/integration/attachments-of-records.integration.spec.ts` (new).
**Copy this:** `listForRecord` in `platform/files/infra/repository.ts` and `listRecordAttachments` in `platform/files/src/application/attachments.ts`.

**Acceptance tests (integration)**
- TC1 Given three records of one entity with two, none and one attachment, when the read is called, then one call returns a map with the two lists and an empty list for the third, in the order of creation.
- TC2 Given 100 record ids, when the read is called, then the number of statements is fixed (one).
- TC3 Given an attachment of another tenant, or of another entity with the same id, when the read is called, then it is not returned.
- TC4 Given the same record ids asked one by one with `listRecordAttachments`, when the read is called, then each list equals the one the many-records read gives for that id.
- TC5 Given an empty list of ids, when the read is called, then the answer is an empty map and no statement runs.

**Out of scope:** checking access to the records (the caller's module does that, as `listRecordAttachments` says), attaching, downloads.
**Depends on:** none.
**Size:** about 140 lines.
**Recorded defaults:** like `listRecordAttachments` the function does not check access to the records. It returns what `listRecordAttachments` returns for each record (`AttachmentView`), so a caller can swap one for the other. The ids are checked as uuids before the query.

## QS10: Start picks and stores the sample

Part of W19 (S1, S2, and the tenant's numbers of S1).

**Usual review.**

**Why.** Today a standard has `minimumUnits` and nothing else about a sample, and the inspector picks each unit (D2, D7). S2 has the system pick the sample when the inspection starts, store it with the inspection with where each unit came from, sample a request that names several lots lot by lot, and skip the plan for a request that has no handling units.

**Goal:** Starting an inspection on a standard whose plan is `all`, `fixed` or `percentage` on the basis `units` works out the plan's numbers (the tenant's over the pack's), sizes the sample for each lot, picks the units, and stores the sample rows and the plan snapshot in the same command.
**Module:** core/quality. **Schema journal:** none (uses the table of the schema task).
**Contract:** merged by the sampling-plan contract task and the schema task.
**Generator:** none.
**Files:** `core/quality/application/sample-at-start.ts` (new), `core/quality/application/start-inspection.ts`, `core/quality/application/ports.ts` (optional `tenantSampling` port), `core/quality/infra/sample-repository.ts` (new: insert and read sample rows), `core/quality/infra/inspection-repository.ts` (`samplingSnapshot` on insert), `core/quality/tests/integration/start-sample.integration.spec.ts` (new), `core/quality/tests/integration/start-sample-fixtures.ts` (new), `core/quality/README.md`, `core/quality/AGENTS.md`.
**Copy this:** `core/quality/application/start-inspection.ts` itself (how the tenant's limits are applied in `parametersToStart`), `core/quality/tests/integration/start-inspection-fixtures.ts` and `core/quality/tests/integration/start-inspection.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a standard with no plan, when an inspection starts, then it is exactly as today: no sample rows and `sampling_snapshot` is null.
- TC2 Given a plan `percentage` 10 with minimum 4, selection `systematic`, and a request of 40 handling units of one lot, when an inspection starts, then four `joined` rows with origin `plan` are stored, their units 10 places apart, and the snapshot says lot size 40 and target 4.
- TC3 Given the same Start sent again with the same `commandId`, when it runs, then the stored result is returned and nothing is added; given the same request replayed, then it picks the same units, because the generator is seeded by the request id.
- TC4 Given a request that names two lots of 20 units each, when an inspection starts, then the count is worked out for each lot (10 percent, minimum 4: 4 each), so no lot is left out, and each row keeps its lot code.
- TC5 Given selection `manual`, when an inspection starts, then no row is stored; the snapshot states the target and the inspector picks the units.
- TC6 Given a request with one stock key and no key rows (no handling units), when an inspection starts, then the plan is skipped: the snapshot says `skipped`, no row is stored, and Start succeeds.
- TC7 Given the `tenantSampling` port gives `percentage: "30"`, when an inspection starts, then the plan used, and stored in the snapshot, has 30; given numbers that no longer fit the pack's plan (a maximum below the pack's minimum), then Start is refused `standard_limits_do_not_fit` naming the number, and nothing is stored.
- TC8 Given method `all`, when an inspection starts, then every unit joins with origin `plan`; given `fixed` with count 3, three do; given a count above the lot, all do.
- TC9 Given a plan whose method is `acceptance_table` or whose basis is `pieces`, when an inspection starts, then Start throws an `Error` naming the method or basis and nothing is stored (the table and the pieces tasks build them; no pack has such a plan before they do).
- TC10 Given a request of another branch, a stale version, or a request not `ready`, when an inspection starts, then it is refused as before.

**Out of scope:** units that receiving flagged, the acceptance table, the pieces basis (each has its own task), taking a unit out, growth after a failed unit, finishing by the sample, reading the run with its sample, the host's wiring of `tenantSampling`.
**Depends on:** QS4, QS6, QS8.
**Size:** about 370 lines.
**Recorded defaults:**
- The plan comes from `standard.sampling` of the standard the host lists. The tenant's numbers come from the new optional port `tenantSampling(tx, { tenantId, branchId, standardCode, at })`, which returns the numbers as `settableSamplingNumbers` takes them. Without the port, or with no numbers set, the pack's plan stands. The numbers are checked again at Start with `problemsWith`.
- Lots: a unit's lot is the `lot_code` of its request stock key row. Units with no lot code form one group. The count is worked out for each group from the group's units. Units are those the inspection stored, one for each stock key; the pick works on the stored `position`, never on the label (the label order at Start uses `localeCompare`, which depends on the server's locale data).
- A request with no `inspection_request_stock_key` rows has no handling units (it has one unit, named by its lot code, or Start refuses it).
- The snapshot is written with `canonicalParams`, so every decimal in it is a string. A request that is not a follow-up has `round` 1.

## QS11: Start: units that receiving flagged join the sample

Part of W19 (S3). The switch is off in the pack and a tenant turns it on.

**Usual review.**

**Why.** Receiving flags a package whose weight is beyond tolerance, and quality already reads those findings through the host port `receivingFindings`. "Flagged units are always inspected" is one customer's rule, so core does not assume it (rule 8): it is a switch of the plan, off by default.

**Goal:** When the plan's switch is on, every unit of the request that has a receiving finding joins the sample, on top of the plan's count, with origin `flag`.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (the origins).
**Generator:** none.
**Files:** `core/quality/application/flagged-units.ts` (new), `core/quality/application/sample-at-start.ts` (made by the Start-sample task), `core/quality/application/start-inspection.ts`, `core/quality/tests/integration/start-flagged-units.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/application/read-request-findings.ts` (how the port is called with the source line) and `core/quality/tests/integration/request-findings.integration.spec.ts` for the fixtures.

**Acceptance tests (integration)**
- TC1 Given the switch is off (the default), when an inspection starts, then the port is not called and no unit joins by flag.
- TC2 Given the switch on, 40 units, a plan of 4 and findings for two packages, when an inspection starts, then six rows are stored: four `plan` and two `flag`; a flagged unit is not also drawn by the plan, so the plan's count stays on top.
- TC3 Given a flagged unit of the second of two lots, when an inspection starts, then it is left out of the pool of its own lot, and each lot still gets its own count.
- TC4 Given a request with no source line, or no `receivingFindings` port, when an inspection starts, then no unit is flagged and Start succeeds.
- TC5 Given a finding for a package that is not a handling unit of the request, when an inspection starts, then it is ignored.
- TC6 Given a finding's `packageCode`, then a unit matches when its handling unit code equals it (the code receiving writes into the request's stock keys is the declared package's code).
- TC7 Given the tenant turned the switch on in its numbers while the pack's is off, when an inspection starts, then flagged units join; given the pack's is on and the tenant turned it off, then none do.
- TC8 Given selection `manual`, when an inspection starts, then flagged units are still stored as rows with origin `flag`, and the inspector picks the rest.
- TC9 Given a plan `all`, when an inspection starts, then every unit joins as `plan` and a flagged unit is not stored twice.

**Out of scope:** other kinds of finding (they join as receiving records them), the host's reading of findings (it exists), screens.
**Depends on:** QS10.
**Size:** about 200 lines.
**Recorded defaults:** the match is `finding.packageCode = request stock key.handlingUnitCode` (receiving writes the declared package code as the unit code). The plan counts from the units that are not flagged. With method `all` the flagged units are simply members of it.

## QS12: Start: the acceptance table end to end

Part of W19 (S7).

**Usual review.**

**Why.** With `acceptance_table` the accept and reject numbers follow the lot size. The row for the lot size is resolved at Start and its numbers are stored with the inspection's parameters (D4), and the scoring method `acceptance_count` reads its numbers there, so a later edit of the table changes no past result. A request that names several lots is still sampled so that no lot is left out (S2).

**Goal:** Start resolves the table row for the lot size, splits its sample size across the request's lots, picks the units, and stores the row's numbers in the inspection's parameters.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (the plan, the table, `sampling_table_has_no_band`).
**Generator:** none.
**Files:** `core/quality/domain/scoring/acceptance-count-params.ts` (made by the acceptance-count method task, QA1: adds `withTableRow`), `core/quality/application/sample-at-start.ts` (made by the Start-sample task), `core/quality/application/start-inspection.ts`, `core/quality/tests/acceptance-count-table-row.spec.ts` (new), `core/quality/tests/integration/start-table.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `parametersToStart` in `core/quality/application/start-inspection.ts` (parameters are changed before they are stored) and `core/quality/domain/scoring/characteristic-limits-params.ts`.

**Acceptance tests (unit and integration)**
- TC1 Given a table plan, a lot of 120 handling units, and the band 91 to 150 with sample size 13 and `class_x` accept 1 reject 2, when an inspection starts, then the stored parameters hold accept 1 and reject 2 for `class_x`, and the snapshot holds the row.
- TC2 Given the pack's table edited after Start, when the inspection is scored, then it still uses its stored numbers (a lot with 2 defects of `class_x` fails by the stored reject number).
- TC3 Given a standard whose method is not `acceptance_table`, when an inspection starts, then its stored parameters are byte for byte what they were.
- TC4 Given a request of two lots (30 and 90 units) and a row with sample size 13, when an inspection starts, then 13 is spread across the lots in proportion (3 and 10 by largest remainder), at least 1 for each lot, and each lot is picked from by the plan's selection.
- TC5 Given a request with fewer units than lots would need, when an inspection starts, then every lot still gets 1 unit and the total may exceed the row's size.
- TC6 Given a lot size below the first band or above the last, when an inspection starts, then Start is refused `sampling_table_has_no_band` and nothing is stored.
- TC7 Given a row that names a class code the parameters do not list, when an inspection starts, then Start is refused naming the code and the standard.
- TC8 Given a table plan on selection `manual`, when an inspection starts, then no unit is picked, the snapshot's target is the row's size and the numbers are stored.

**Out of scope:** the method itself (the acceptance-count method task), the pieces basis (its own task), the table's contents.
**Depends on:** QA1, QS5, QS10.
**Size:** about 380 lines.
**Recorded defaults:**
- The parameters of `acceptance_count` name each class with `accept` and `reject` (`classes: { <classCode>: { accept, reject } }`, whole numbers). QA1 is amended so that they may be omitted for a standard whose plan is `acceptance_table`; Start fills them from the row.
- Lot size on the basis `units` is the number of handling units of the whole request. The table is read once for the request, because the numbers judge one lot result; its sample size is split across the lots by largest remainder in proportion to their units, with at least 1 for each lot, so S2's "no lot is left out" holds. This is the tech lead's reading: S2 and S7 do not say how a table meets several lots.

## QS13: Taking a unit out of the sample, with a reason

Part of W19 (S4).

**Usual review.**

**Why.** An inspector may take a unit out of the sample when it cannot be inspected, for example one that cannot be found. It needs `quality.inspection.save` and a reason code from the pack. It is a new row, never a delete (D3). A unit that has a result is not taken out, and neither is one that joined through a flag or a failed unit. When a unit of the plan is taken out, the system picks the next one by the same rule while one is left.

**Goal:** A command takes a unit out of the sample with a reason, stores the removal and picks the replacement, and the setup read lists the reasons.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (`removeSampleUnitSchema`, `sampleErrors`, `unitRemovalReasons`).
**Generator:** `command`.
**Files:** `core/quality/application/remove-sample-unit.ts` (new), `core/quality/application/ports.ts` (the `defectCatalogue` result also holds `unitRemovalReasons`), `core/quality/application/read-inspection-setup.ts`, `core/quality/infra/sample-repository.ts` (made by the Start-sample task), `core/quality/api/quality.controller.ts` (`POST inspection-units/:inspectionUnitId/sample-removal`), `core/quality/tests/integration/remove-sample-unit.integration.spec.ts` (new), `core/quality/tests/route-permissions.spec.ts`, `core/quality/README.md`, `core/quality/AGENTS.md`.
**Copy this:** `core/quality/application/void-result-line.ts` (a command on a unit) and its controller route, and `core/quality/tests/integration/capture.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a plan unit with no lines, when it is taken out with a listed reason, then a `taken_out` row is stored, the next unit by the plan's rule joins (a `joined` row) with origin `plan`, and the result names it in `replacementUnitId`.
- TC2 Given a manual plan, or a unit the inspector added, when the unit is taken out, then it is taken out and `replacementUnitId` is null.
- TC3 Given a unit that has a measurement or a defect line (voided or not), or a finished unit, when the unit is taken out, then it is refused `unit_has_result` naming its label.
- TC4 Given a unit that joined by flag or as a failed unit, when the unit is taken out, then it is refused `unit_joined_by_rule`; a unit outside the sample is `unit_not_in_sample`; one already taken out is `unit_removed_from_sample`.
- TC5 Given a reason code that the pack does not list, or a pack that lists none, when the unit is taken out, then it is refused `removal_reason_unknown` at `reasonCode`.
- TC6 Given no unit left to replace it, when the unit is taken out, then the removal is stored, `replacementUnitId` is null and the sample is smaller.
- TC7 Given a finished inspection, when the unit is taken out, then it is refused `inspection_not_open`; a unit of another branch is not found.
- TC8 Given the same `commandId` twice, when the unit is taken out, then one removal and one replacement are stored.
- TC9 Given two removals at once on one inspection, when the unit is taken out, then they do not pick the same replacement.
- TC10 Given a person without `quality.inspection.save`, when the unit is taken out, then the route refuses; the route-permission test lists it.
- TC11 Given the setup read, when the unit is taken out, then it lists the pack's removal reasons with their words.

**Out of scope:** the host's reading of the reasons from the pack (the host pack task), adding a unit (the capture task), screens.
**Depends on:** QS10.
**Size:** about 330 lines.
**Recorded defaults:**
- A unit "has a result" when it has any measurement or defect line (voided or not) or a unit result.
- Lock order is the finish command's: the inspection row first, then the unit row. (Capture commands lock only the unit, so no cycle.) The command reads the unit once without a lock to find its inspection, locks the inspection and the unit, and checks again.
- The replacement uses the plan stored in the snapshot, the sample rows, the removals so far and the seed text with the removal count (`<seed>:replace:<n>`). The replacement carries the lot of the unit it replaces (it is picked from the same lot).
- The audit rows are the `taken_out` row and, when there is one, the replacement `joined` row.
- The replacement pool is the units of the inspection that are not in the sample, not taken out, and have no result in an earlier round (in round 1 there is none; the follow-up Start task supplies the earlier-round set).

## QS14: Capturing on a unit outside the sample adds it

Part of W19 (S2, S4: "origin: the inspector").

**Usual review.**

**Why.** With a plan, the inspector can still work on a unit the system did not pick (a unit can be scanned). The unit then joins the sample with origin `inspector`, so the run shows where every inspected unit came from. A unit that was taken out cannot be worked on.

**Goal:** The first measurement or defect on a unit that is not in the sample adds it with origin `inspector`, and a unit taken out refuses capture.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (origins, `unit_removed_from_sample`).
**Generator:** none.
**Files:** `core/quality/application/capture-support.ts`, `core/quality/application/record-result.ts`, `core/quality/application/record-defect.ts`, `core/quality/infra/sample-repository.ts` (made by the Start-sample task), `core/quality/tests/integration/capture-joins-sample.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/application/capture-support.ts` (`loadOpenUnit`) and `core/quality/tests/integration/capture.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given an inspection with a plan and a unit outside the sample, when a measurement is recorded, then one row with origin `inspector` is stored; a second line on the same unit stores none.
- TC2 Given a unit already in the sample, when a line is recorded, then no row is added.
- TC3 Given a unit taken out, when a line is recorded, then a measurement and a defect are refused `unit_removed_from_sample`, and nothing is stored.
- TC4 Given an inspection with no plan, or a skipped plan, when a line is recorded, then no row is ever stored, as today.
- TC5 Given selection `manual`, when a line is recorded, then the first captured unit becomes a sample row with origin `inspector`.
- TC6 Given the same command sent twice, when a line is recorded, then one row.
- TC7 Given a void of a line, when a line is recorded, then it never adds a row.

**Out of scope:** the screens, units judged in an earlier round (the follow-up Start task), growth.
**Depends on:** QS10, QS13.
**Size:** about 220 lines.
**Recorded defaults:** the row is added in the capture command's own transaction, after the unit lock and before the line is written. An inspector never adds a unit by a separate command: working on it is the act.

## QS15: The sample grows after a failed unit

Part of W19 (S5, "by rule, while the inspection is open").

**Usual review.**

**Why.** The plan says what a failed unit does to the sample: nothing, raise the sample to a higher percentage, or inspect every unit. When a unit is finished with the verdict `fail`, the sample grows, once. The inspection stays open, so no state goes back, and it cannot finish before the larger sample is done (the finish task).

**Goal:** Finishing a unit with the verdict `fail` adds the extra units the plan asks for, once for the inspection.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (origins).
**Generator:** none.
**Files:** `core/quality/application/finish-unit.ts`, `core/quality/application/grow-sample.ts` (new), `core/quality/infra/sample-repository.ts` (made by the Start-sample task), `core/quality/infra/result-repository.ts` (count of failed unit results of an inspection), `core/quality/tests/integration/grow-sample.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/application/finish-unit.ts` (what it stores) and `core/quality/tests/integration/finish.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given 10 percent with minimum 4 of 40 units and `raise` to 30, when the first unit fails, then 8 rows with origin `failed_unit` are added (12 in all), picked by the plan's selection and the seed with `:raise`, from the units not in the sample and not taken out.
- TC2 Given a second failed unit, when a unit is finished, then nothing is added: the sample grows once.
- TC3 Given `onUnitFail` `all`, when a unit is finished, then every unit not yet in the sample is added.
- TC4 Given `none`, or a verdict of `pass` or `within_tolerance`, when a unit is finished, then nothing is added.
- TC5 Given selection `manual`, when a unit is finished, then no row is added; the target is raised for the finish task to read.
- TC6 Given fewer units left than needed, when a unit is finished, then all that are left are added.
- TC7 Given two lots, when a unit is finished, then each lot grows to its own raised count.
- TC8 Given an inspection that is a follow-up round, when a unit is finished, then it never grows.
- TC9 Given the same finish command sent twice, when a unit is finished, then it grows once.
- TC10 Given no plan, or a skipped plan, when a unit is finished, then nothing is added.
- TC11 Given two units of one inspection that fail at once in two transactions, when both are finished, then the extra units are added once, because the picks are deterministic and the insert ignores a row that already exists (`on conflict do nothing`); neither finish fails.

**Out of scope:** refusing a finish while the larger sample is open (the finish task), screens, "Hold lot" (not in the amendment).
**Depends on:** QS10.
**Size:** about 320 lines.
**Recorded defaults:**
- "The first failed unit" is the failed unit result that makes the count of failed unit results of the inspection equal to one, read in the same transaction after the result is inserted. No marker is stored.
- The raised count for a lot is the raised size of the pure sampling functions for that lot (percentage rounded up, the plan's minimum and maximum, never above the lot); the added units are the difference.
- A follow-up round does not grow: the number of further units was asked for by a person, and a failed lot needed a second person for it (S5).
- Finishing a unit locks only the unit row (the finish-inspection command locks the request, the inspection, then the units, so taking the inspection lock here could deadlock). Two failing finishes at once therefore both see their own result only; the insert of the same deterministic rows with `on conflict do nothing` makes the second a no-op.
- "A follow-up round never grows" is the tech lead's reading (a failed lot needed a second person to ask for the round); it is not in S1 to S8.

## QS16: Finishing an inspection needs the whole sample

Part of W19 (S2: "An inspection with a plan finishes only when every unit of its sample is finished").

**Usual review.**

**Why.** `minimumUnits` stays the rule for a standard without a plan. With a plan, the lot result covers the sample, so the inspection must not finish while a sample unit is open, including the units added after a failed unit, and not before a manual plan's count is reached.

**Goal:** `finishInspection` refuses while the sample is not finished, naming the units, and keeps `minimumUnits` for an inspection with no plan.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (`sample_not_finished`).
**Generator:** none.
**Files:** `core/quality/application/finish-inspection.ts`, `core/quality/application/sample-progress.ts` (new), `core/quality/infra/sample-repository.ts` (made by the Start-sample task), `core/quality/tests/integration/finish-sample.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `refuseUnfinishedUnits` in `core/quality/application/finish-inspection.ts` and `core/quality/tests/integration/finish.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a plan of 4 units and 3 finished, when the inspection is finished, then Finish is refused `sample_not_finished` naming the open unit's label; with 4 finished it stores a lot result over 4.
- TC2 Given a unit taken out, when the inspection is finished, then it is not needed; its replacement is.
- TC3 Given a manual plan with target 4, when the inspection is finished, then 4 finished inspector-added units finish it, and 3 are refused with the count.
- TC4 Given growth after a failed unit, when the inspection is finished, then the extra units are needed too, and the refusal names them; on a manual plan the raised target is needed.
- TC5 Given a standard with no plan, when the inspection is finished, then `minimumUnits` behaves as today (`too_few_units_inspected`).
- TC6 Given a skipped plan, when the inspection is finished, then the rule is the no-plan rule.
- TC7 Given open units outside the sample, when the inspection is finished, then they do not block and are not scored.
- TC8 Given a unit started (it has lines) and not finished, when the inspection is finished, then the existing `inspection_unit_not_finished` refusal still comes first.
- TC9 Given a follow-up round, when the inspection is finished, then the units that are needed are the further units asked for (a manual count) and `minimumUnits` is not applied.

**Out of scope:** pieces (their own task), scoring over rounds (its own task), screens.
**Depends on:** QS10, QS15.
**Size:** about 250 lines.
**Recorded defaults:** a snapshot with `selection` `manual`, or with no plan, is read as a count to reach (`targetSize`, raised after a failed unit when the plan raises); any other selection is read as the set of sample rows not taken out. A plan's `minimumUnits` is ignored while a plan exists, as the amendment says.
- For a round above 1 the inspection reads `snapshot.furtherUnits` as the count to reach, in place of `minimumUnits`.

## QS17: Pieces: the target, the pieces checked, finishing by pieces

Part of W19 (S7: "the inspection finishes when the pieces checked reach the sample size").

**Usual review.**

**Why.** With the basis `pieces` the sample is a number of pieces, so Start picks no unit. The inspector states how many pieces of each opened unit were checked, stored on the inspection unit, and the inspection finishes when the pieces checked reach the sample size.

**Goal:** Start stores a target in pieces for a plan on pieces, finishing a unit takes and stores `piecesChecked`, and finishing the inspection checks the total against the target.
**Module:** core/quality. **Schema journal:** none (the column exists).
**Contract:** merged (`piecesChecked`, the errors).
**Generator:** none.
**Files:** `core/quality/application/sample-at-start.ts` (made by the Start-sample task), `core/quality/application/finish-unit.ts`, `core/quality/application/finish-inspection.ts`, `core/quality/application/sample-progress.ts` (made by the finish-by-sample task), `core/quality/infra/result-repository.ts` (`markUnitFinished` writes `pieces_checked`), `core/quality/tests/integration/pieces.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/application/finish-unit.ts` and `core/quality/tests/integration/finish.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given the basis `pieces`, a lot of 500 `H87` and a plan `fixed` of 50, when an inspection starts, then no unit row is stored and the snapshot target is 50 pieces; given a table plan on pieces, the lot size is 500 and the row's size is the target.
- TC2 Given the basis `pieces` and a lot in `KGM`, or a lot quantity of `500.5` `H87`, when an inspection starts, then Start is refused `pieces_basis_needs_count_unit` naming the unit or the quantity.
- TC3 Given a plan on pieces, when a unit is finished without `piecesChecked`, then it is refused `pieces_checked_required`; with 20 it is stored on the unit and the audit row names it.
- TC4 Given a plan on units, or no plan, when a unit is finished with `piecesChecked`, then it is refused `pieces_checked_not_allowed`.
- TC5 Given a unit of 30 pieces, when it is finished with `piecesChecked` 31, then it is refused `pieces_checked_too_many`.
- TC6 Given a target of 50 pieces and three finished units of 20 pieces checked, when the inspection is finished, then it succeeds (60 is at least 50); with 40 in all it is refused `sample_pieces_short` naming 40 of 50.
- TC7 Given a retry of the same finish, when it runs, then the pieces are stored once; the run reads each unit's `piecesChecked` back.

**Out of scope:** the target of a follow-up round of a plan on pieces (its further units are units, each finished with its pieces checked), screens.
**Depends on:** QS12, QS16.
**Size:** about 400 lines.
**Recorded defaults:** `piecesChecked` is a whole number from 1 and at most the unit's quantity (a count of pieces is a whole number, as `unitCount` is; the lot quantity is a decimal string converted with a whole-number check). It is written once, in the same update that marks the unit finished. The inspection's pieces total is the sum over its finished units. In a follow-up round of a plan on pieces the number of further units is a number of units and each finished unit states its pieces checked.

## QS18: Reading a run with its sample

Part of W19 (S2: the run shows the sample and where each unit came from).

**Usual review.**

**Why.** The unit picker and the decision page need to know which units are in the sample, where each came from, which were taken out and why, how big the sample is and how far it has got, and that the plan was skipped.

**Goal:** `readInspectionRun` returns the `sample` summary and each unit's lot, origin, removal and pieces, in a fixed number of statements.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (the sample on the run).
**Generator:** `query`.
**Files:** `core/quality/application/read-inspection-run.ts`, `core/quality/application/sample-view.ts` (new), `core/quality/infra/inspection-queries.ts` (sample rows, removals, lot codes), `core/quality/tests/integration/inspection-run-sample.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/application/read-inspection-run.ts` and `core/quality/tests/integration/inspection-run.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given an inspection with a plan, then each unit shows `sampleOrigin` (`plan`, `flag`, `failed_unit`, `inspector`, or null when outside the sample), and `sample` has method, basis, selection, target, lot size, units in the sample and units finished.
- TC2 Given a unit taken out, then it shows `removal` with the reason's words (the pack's, or the code when the pack no longer lists it), who and when, and is not counted in the sample.
- TC3 Given a failed unit and a raising plan, when the run is read, then `raised` is true and the target is the larger one; on a manual plan the raised target is read the same way.
- TC4 Given a skipped plan, when the run is read, then `sample.skipped` is true and the units show no origin.
- TC5 Given no plan, when the run is read, then `sample` is null and every unit's origin is null, as before.
- TC6 Given a plan on pieces, when the run is read, then `sample.piecesChecked` is the sum and each finished unit shows its own.
- TC7 Given two lots, when the run is read, then `sample.lots` lists each lot's size and target, and each unit shows its `lotCode`.
- TC8 Given 40 units, when the run is read, then the number of statements is the same as for 4 (a fixed number more than today).

**Out of scope:** rounds (`round`, `earlierResult`), photos, screens.
**Depends on:** QS10, QS13.
**Size:** about 280 lines.
**Recorded defaults:** the target is the sum of the snapshot's lot targets; after a failed unit on a raising plan it is the sum of the raised targets (derived, not stored). `lotCode` of a unit is read from the request's stock key rows in one statement with the units. The removal's words come from the `defectCatalogue` port's `unitRemovalReasons`.

## QS19: A follow-up request for the same stock

Part of W19 (S5, option (c): "A new request that follows the first").

**RBP reads before merge.** It creates a request on stock that another request has just held.

**Why.** Asking for more units never opens a finished inspection again (D3). It creates a new request for the same stock that names the request it follows (`previousRequestId`) and keeps that request's source document, so the receipt level of D6 and the receiving findings still apply to it. The decision command (next task) calls this in its own transaction, so it must be a function of its own, with its own tests.

**Goal:** `core/quality` has one function that creates the follow-up request of a decided request: same item, variant, supplier, lot and stock keys, the source document kept, a new number, and `previousRequestId` set.
**Module:** core/quality. **Schema journal:** none (the narrowed source-line key is in the schema task).
**Contract:** merged (the request fields exist; the follow-up has no new field).
**Generator:** none.
**Files:** `core/quality/application/follow-up-request.ts` (new), `core/quality/application/create-request.ts` (extracts `startingState` and `requestRow` for reuse; refuses a source line together with `previousRequestId`), `core/quality/infra/request-repository.ts` (`findRequestToFollow`), `core/quality/tests/integration/follow-up-request.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/application/create-request.ts` (number allocation, `startingState`, `storeRequest`, `refuseStockUnderInspection`, the `inspectionRequested` notice).

**Acceptance tests (integration)**
- TC1 Given a decided request with three stock keys, when its follow-up is created, then the new request has the same kind, source, item, variant, supplier, lot code and quantity, copies of the three stock key rows (same keys, quantities and lot codes), a new number, `previousRequestId` set, and no note.
- TC2 Given a request with a source line, when the follow-up is created, then the follow-up keeps module, type, id and line; the source-line key is not violated; a plain second create for the same line is still refused.
- TC3 Given a request from production output, when the follow-up is created, then the follow-up is of source `production_output` and names the same production order.
- TC4 Given a request with one stock key and no key rows, when the follow-up is created, then the follow-up has the same `stock_key_id` and no key rows.
- TC5 Given the stock sits in a quality place, when the follow-up is created, then the follow-up is `ready`; given it does not, `requested`; the decision is the one `create-request` makes.
- TC6 Given the optional `inspectionRequested` port, when the follow-up is created, then it is told once, after the outermost commit, never on a replay.
- TC7 Given a request that is not `decided`, when the follow-up is created, then the function throws an `Error` naming the request: it is the caller's mistake.
- TC8 Given a follow-up of a goods receipt line, when the follow-up is created, then `receiptOf` answers the same receipt for both, so the receipt result and the failed-receipt refusal apply to it.
- TC9 Given two follow-ups created at once for different requests, when the follow-up is created, then the numbers differ and neither fails.
- TC10 Given the audit rows, when the follow-up is created, then the insert names the request it follows.
- TC11 Given the public create command with a source document that has a line and a `previousRequestId`, when the follow-up is created, then it is refused at `previousRequestId` ("A request with a source line cannot name a request it follows"); a create with a source line and no previous id, and one with a previous id and no source line, work as today.
- TC12 Given a goods receipt whose first request was decided and whose follow-up is open, when the receipt's releases are read (`findReceiptReleases`), then it shows one open request, and after the follow-up is released `lastReleasedAt` is the follow-up's.
- TC13 Given a follow-up of a receipt line, when the whole receipt is rejected, then the follow-up is rejected too (it is found by the receipt like any request).

**Out of scope:** cancelling a follow-up (no cancel command exists; the stock stays held), the decision (its own task), Start of the follow-up, any change of the first request's stock (nothing moves), screens.
**Depends on:** QS3, QS8.
**Size:** about 330 lines.
**Recorded defaults:**
- The caller (the decision task, built last; until then only tests call it) has already marked the first request `decided`; the function takes the number after validation (like `create-request`) and then runs `refuseStockUnderInspection`, which passes because the first request is no longer open.
- The follow-up keeps `kind`, `priority` and `dueDate` of the first request. The note is empty. The creator is the person deciding.
- The follow-up's state is worked out as for a new request, not copied.
- Why TC11: the narrowed source-line key lets a request that names a previous request share a line, and `create-request.ts` stores `previousRequestId` unchecked. Nothing in `core/production`, `core/purchasing` or the host sends a line with a previous id (goods receipt confirm sends null), so the refusal covers every source. Only this function sets both.

## QS20: Start of a follow-up round

Part of W19 (S6).

**Usual review.**

**Why.** A follow-up runs with the standard and the stored parameters of the request it follows (D4). Limits that a tenant changed in between do not apply, because units of both rounds are judged together. Its sample is picked from the units that have no result in an earlier round, and a unit is inspected once.

**Goal:** Starting an inspection on a follow-up request copies the earlier round's standard and stored parameters, refuses another standard, builds the pool of units with no earlier result, and picks the further units.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (`standard_fixed_by_round`, `unit_judged_in_earlier_round`).
**Generator:** none.
**Files:** `core/quality/application/start-inspection.ts`, `core/quality/application/follow-up-start.ts` (new), `core/quality/infra/round-queries.ts` (new: the requests a request follows, and the stock keys with a result in them), `core/quality/application/capture-support.ts` (refuses a unit judged earlier), `core/quality/application/remove-sample-unit.ts` (made by the take-out task: its replacement pool leaves out units judged earlier), `core/quality/tests/integration/start-follow-up.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/application/start-inspection.ts` and `core/quality/infra/adjusted-lot-queries.ts` (a query across the requests of one lot).

**Acceptance tests (integration)**
- TC1 Given a follow-up of a request whose disposition is `inspect_more` with `further_units` 5, when it starts with the same standard code, then the inspection stores the earlier round's standard code and version, pack version, method key and version, `minimumUnits` and its `params_snapshot` byte for byte, and the tenant's limits are not read.
- TC2 Given another standard code, when Start runs, then it is refused `standard_fixed_by_round` at `standardCode`.
- TC3 Given the earlier round judged 8 of 40 units, when the follow-up starts, then it has an inspection unit for every stock key, and 5 are picked from the 32 with no result, with origin `plan`, by the earlier plan's selection and the follow-up's own request id as seed.
- TC4 Given the earlier plan was `manual`, or the earlier standard had no plan, when the follow-up starts, then no unit is picked, the snapshot's target is 5 (`furtherUnits`) and the inspector adds the units.
- TC5 Given a unit that has a result in an earlier round, when a measurement or a defect is recorded on it in the follow-up, then it is refused `unit_judged_in_earlier_round`.
- TC6 Given a request that follows a request decided `adjust` (not `inspect_more`), when Start runs, then it works as for any request: the standard is chosen again.
- TC7 Given a follow-up of a follow-up (round 3), when it starts, then the pool leaves out the units judged in rounds 1 and 2.
- TC8 Given the snapshot of a follow-up, when it is read, then it records the round (2), `furtherUnits`, the earlier plan (or no plan) and the earlier table row; units that receiving flagged never join a follow-up.
- TC9 Given the same Start sent twice with the same `commandId`, when it runs, then one inspection is stored.
- TC10 Given fewer units with no result than `further_units`, when the follow-up starts, then all units that remain are picked.
- TC11 Given a unit of the follow-up's sample taken out with a reason, when the replacement is picked, then it is a unit with no result in any earlier round.

**Out of scope:** the lot result over the rounds and the run's round fields, the release rule over the rounds, the decision itself (each has its own task), screens.
**Depends on:** QS8, QS10, QS13, QS19.
**Size:** about 390 lines.
**Recorded defaults:**
- Fixtures: the decision task is built last, so these tests insert the first request's `inspect_more` disposition row directly through the disposition repository (the schema task already accepts the value) and create the follow-up with the follow-up-request function.
- A request is a follow-up round when its `previous_request_id` is set and the disposition of that request has the action `inspect_more`. `further_units` comes from that disposition.
- The rounds are found one statement for each round, going back from the request by `previous_request_id`. Depth is the number of rounds, and each round needs a person's decision, so it stays small; no recursive query is used and no raw SQL is allowed.
- The command's `standardCode` must equal the earlier round's. The screen sends it from the earlier inspection.
- Pool: all stock keys of the request that have no `unit_result` in any earlier round's inspection, in position order. `further_units` is for the whole request, never for each lot, so the whole pool is one group.
- "A follow-up round never grows" (the sample-growth task) and "a plan on pieces asks for further units, each with its pieces checked" are the tech lead's readings, not in S1 to S8; the CTO office is asked to approve them with the batch.

## QS21: The lot result over every round, and the run's round fields

Part of W19 (S6: "Its lot result is worked out over every unit finished in any round").

**Independent review, and RBP reads before merge.** The lot result is what the release rule reads.

**Why.** The newest round decides, and it counts every unit inspected so far. The earlier lot results stay as they were stored (D3). The run must say which round it is and show which units were judged earlier, with their verdict.

**Goal:** Finishing a follow-up round scores the lot from the stored unit figures of all rounds, and the run reads `round`, `furtherUnits`, each unit's `earlierResult` and `lotResult.rounds`.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (the run's round fields).
**Generator:** none.
**Files:** `core/quality/application/finish-inspection.ts`, `core/quality/infra/result-repository.ts` (`findStoredScoresOfRounds`), `core/quality/infra/round-queries.ts` (made by the follow-up Start task), `core/quality/application/read-inspection-run.ts`, `core/quality/infra/inspection-queries.ts`, `core/quality/tests/integration/finish-rounds.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `findStoredUnitScores` in `core/quality/infra/result-repository.ts` and `core/quality/tests/integration/finish.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given round 1 judged 4 units with one `fail` and was decided `inspect_more`, when round 2 finishes 4 more passing units, then its lot result is scored by the method over the 8 stored unit figures, `units_inspected` is 8, and round 1's lot result is unchanged.
- TC2 Given the failed unit of round 1, when the inspection is finished, then it stays in round 2's lot figure (the average counts it).
- TC3 Given round 2's figures fail the lot limit, when the inspection is finished, then its lot result is `fail`; given they pass, `pass`.
- TC4 Given three rounds, when the inspection is finished, then the lot result of round 3 covers all three.
- TC5 Given the run of round 2, when the inspection is finished, then `round` is 2, `furtherUnits` is the number asked for, `lotResult.rounds` is 2, and each unit judged in round 1 shows `earlierResult` with round 1 and its verdict; the units of round 2 show null.
- TC6 Given the run of round 1 after round 2 exists, when the inspection is finished, then it reads as before (round 1, its own lot result).
- TC7 Given 3 rounds, when the inspection is finished, then the number of statements for the scores is one for each round, and does not grow with the number of units.
- TC8 Given a unit that appears once in the chain (a unit is inspected once), when the inspection is finished, then no stock key is scored twice.
- TC9 Given a round 1 with no plan, when the inspection is finished, then round 2 finishes by its further units (target) and the lot is scored over both rounds.

**Out of scope:** the release rule (next task), screens, a weighted figure.
**Depends on:** QS20, QS16.
**Size:** about 340 lines.
**Recorded defaults:** the lot is scored by the method from `scoreLot` over the stored unit scores of every finished unit in the chain, unit scores ordered by stock key id so the figure does not depend on the order of rounds. `lotResult.rounds` is the length of the chain, read from the same statements.
- Fixtures insert the `inspect_more` disposition of the first request directly (see the follow-up Start task).

## QS22: The release rule over the rounds

Part of W19 (S6: "D6 reads over the rounds").

**Independent review, and RBP reads before merge.** It decides whether stock is released.

**Why.** D6: a failed unit is never released, a failed lot releases nothing of that lot, and a failed receipt releases nothing of that receipt. Over the rounds, a unit that failed in any round is never released, and the lot verdict is the newest one. A follow-up request is created `ready`, and today a `ready` request may be decided with no inspection (Q12 of 21 Dec), so without a rule a failed lot could be released from its follow-up at once. A follow-up must be decided only after its own inspection, whose lot result covers every round.

**Goal:** A request that follows an `inspect_more` request can be decided only when its own inspection is finished, and the release check reads the failed units of every round.
**Module:** core/quality. **Schema journal:** none.
**Contract:** none new (the refusals exist: `request_not_ready`, `unit_result_failed`, `lot_result_failed`).
**Generator:** none.
**Files:** `core/quality/application/decide-disposition.ts`, `core/quality/infra/inspection-queries.ts` (`findRequestVerdicts`), `core/quality/infra/round-queries.ts` (made by the follow-up Start task), `core/quality/tests/integration/decide-rounds.integration.spec.ts` (new), `core/quality/README.md`.
**Copy this:** `core/quality/tests/integration/decide-per-unit.integration.spec.ts` and `findRequestVerdicts` itself.

**Acceptance tests (integration)**
- TC1 Given a follow-up in `ready` whose earlier lot failed (no inspection yet), when a release, a reject or an adjust is decided, then each is refused `request_not_ready` and nothing is stored.
- TC2 Given the earlier request, decided `inspect_more`, when anyone decides it again, then it is refused `request_not_ready`.
- TC3 Given a unit that failed in round 1 and a finished follow-up whose new units all pass (the lot over both rounds passes), when the whole lot is released, then it is refused `unit_result_failed`; when the failed unit is rejected and the rest released as a partial release, then it is allowed.
- TC4 Given round 1's lot `fail` and round 2's lot `fail` over all units, when a release is decided, then it is refused `lot_result_failed`; a reject is allowed.
- TC5 Given a failed receipt result, when a follow-up of that receipt is released, then it is refused `receipt_result_failed` (the source document is kept).
- TC6 Given a unit that failed in two rounds, when the failed list is read, then it appears once.
- TC7 Given a chain of three rounds, when the failed units are read, then the statements are one for each round.
- TC8 Given a request with no earlier round, when it is decided, then the behaviour is exactly what it is today (including a `ready` request with no inspection).
- TC9 Given a follow-up of a request decided `adjust` rather than `inspect_more`, when it is decided, then only that request's own results count and the `ready` rule does not apply.

**Out of scope:** the lot result itself (its own task), concessions (not built), screens.
**Depends on:** QS21.
**Size:** about 260 lines.
**Recorded defaults:**
- Fixtures insert the `inspect_more` disposition directly (see the follow-up Start task).
- A request is part of a chain only through `previous_request_id` where the earlier request's disposition is `inspect_more`. The "own inspection finished" rule is: the request's state is `awaiting_decision`. `lotFailed` and `lotResultId` stay the request's own lot result, which already covers every round; only `failedStockKeyIds` reads across the chain, one statement for each round.
- This is the tech lead's reading of D6 with S6 and of Q12: Q12 keeps a `ready` request with no inspection releasable, and that stays true for a request that follows nothing.

## QS23: The decision `inspect_more`

Part of W19 (S5, S6: first-pass). It is built last of the group: its guards (Start of a round, the lot over the rounds, the release rule over the rounds) are merged first, so nothing can decide a request `inspect_more` before they exist.

**Independent review, and RBP reads before merge.** It is a decision on held stock.

**Why.** After the result, an inspector may ask for more units: the decision `inspect_more` with the number of further units. Like `adjust`, it posts no inventory command, the stock stays `awaiting_qc`, and the request becomes `decided` with the action `inspect_more`. In the same transaction a follow-up request is created. It is for every source. Until the second-person task lands, a lot whose result is `fail` is refused outright, so nothing is asked for on a failed lot without the check the record requires.

**Goal:** The decide command accepts `inspect_more`, refuses it where the record says, creates the follow-up in the same transaction and returns its id.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (`inspectMoreDecisionSchema`, `followUpRequestId`, the errors).
**Generator:** none.
**Files:** `core/quality/application/decide-disposition.ts` (the command takes `decideDispositionSchema` or `inspectMoreDecisionSchema`), `core/quality/application/inspect-more.ts` (new), `core/quality/infra/disposition-repository.ts` (`INSPECT_MORE_ACTION`, `further_units`), `core/quality/infra/inspection-queries.ts` (units with no result), `core/quality/tests/integration/decide-inspect-more.integration.spec.ts` (new), `core/quality/tests/integration/measures.integration.spec.ts`, `core/quality/README.md`, `core/quality/AGENTS.md`.
**Copy this:** `core/quality/tests/integration/adjust-disposition.integration.spec.ts` for the fixtures and the "nothing moves" assertions, and `assertAdjustable` in `core/quality/application/decide-disposition.ts`.

**Acceptance tests (integration)**
- TC1 Given a finished inspection (`awaiting_decision`), a lot that passed, and `furtherUnits` 5 with at least 5 units without a result, when a person with `quality.disposition.save` decides `inspect_more`, then the request is `decided`, one disposition row has the action `inspect_more` and `further_units` 5, one line for each stock key has that action, no inventory command is called, the stock is still `awaiting_qc`, and the result's `followUpRequestId` is the follow-up created in the same transaction.
- TC2 Given a request in `ready` (no inspection), when `inspect_more` is decided, then it is refused `inspect_more_needs_finished_inspection`.
- TC3 Given every unit of the finished inspection (and of earlier rounds) has a result, or a request with one unit (one result for the whole lot), when `inspect_more` is decided, then it is refused `inspect_more_all_units_inspected`; given `furtherUnits` above the units left, it is refused `further_units_too_many`.
- TC4 Given a lot whose result is `fail`, when anyone decides `inspect_more`, then it is refused `second_person_needed` and nothing is stored (the second-person task replaces this with its check).
- TC5 Given a lot whose result is `pass` or `within_tolerance`, when the person who captured the results decides, then it is accepted: no approval is needed.
- TC6 Given the same `commandId` twice, when the command runs, then one disposition and one follow-up are stored.
- TC7 Given two `inspect_more` with different command ids at once on one request, when both run, then one succeeds and the other is refused (the version check or `disposition_tenant_request_uk`), and one follow-up exists.
- TC8 Given a request already decided, when `inspect_more` is decided, then it is refused as any second decision is (`request_not_ready`).
- TC9 Given the first-pass figure of the period, when it is read, then a lot first decided `inspect_more` counts as decided and not passed, and its follow-up is not counted as a first decision.
- TC10 Given a failed receipt result, when `inspect_more` is decided, then it is allowed (it releases nothing).
- TC11 Given a request decided `adjust`, when the lot is later released, then the adjusted-lot rule is untouched by this task.

**Out of scope:** the second-person check, Start of the follow-up, the lot result and the release rule over rounds (each has its own task and is merged before this one), the approval inbox (W1), a cap on the number of rounds (none: Q4), screens, a concession.
**Depends on:** QS19, QS20, QS22.
**Size:** about 360 lines.
**Recorded defaults:**
- `further_units_too_many` and the count of "units left" are the tech lead's additions to S5, which says only "refused when every unit of the lot has a result".
- Units "without a result" are the `inspection_unit` rows of the finished inspection and of earlier rounds that have no unit result (a request with one stock key and no key rows has one unit, so it is always refused).
- The follow-up is created after the request is marked decided and before the stock-cover checks, so those checks see both requests. The disposition's `state` is `recorded`. `further_units` is stored on the disposition so that Start of the follow-up can read it.

## QS24: The second person for a failed lot

Part of W19 (S5: "A lot whose result is `fail` needs a second person"; decision 8).

**RBP reads before merge.** It decides whether a failed lot may be inspected again, and it adds a permission.

**Why.** A further round can turn the verdict, so asking for it on a failed lot is treated as a concession is: it also needs `quality.inspection.approve`, from a person who captured none of the results. Until now the decision refuses a failed lot outright. A lot that has not failed needs no approval, because `inspect_more` releases nothing.

**Goal:** `inspect_more` on a failed lot is accepted only from a person who holds `quality.inspection.approve` and captured none of the results of any round.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (`second_person_needed`).
**Generator:** none.
**Files:** `core/quality/application/inspect-more.ts` (made by the `inspect_more` decision task), `core/quality/application/decide-disposition.ts` (the factory gets `mayApprove`), `core/quality/infra/inspection-queries.ts` (the people who captured), `core/quality/domain/permissions.ts` (`inspectionApprove`), `core/quality/api/quality.controller.ts`, `core/quality/index.ts`, `core/quality/tests/integration/inspect-more-second-person.integration.spec.ts` (new), `core/quality/tests/permissions.spec.ts`, `core/quality/tests/route-permissions.spec.ts`, `core/quality/README.md`, `core/quality/AGENTS.md`.
**Copy this:** `core/quality/tests/integration/adjust-disposition.integration.spec.ts` for the fixtures, and `standardLimitEdit` in `core/quality/domain/permissions.ts` for a permission. The demo role that holds the permission is made by the host storage task.

**Acceptance tests (integration)**
- TC1 Given a lot whose result is `fail` and a person without `quality.inspection.approve`, when the decision is made, then `inspect_more` is refused `second_person_needed` and nothing is stored.
- TC2 Given a person who holds the permission and recorded a measurement or a defect, voided a line, finished a unit or finished the inspection in any round of the lot, when the decision is made, then it is refused `second_person_needed`.
- TC3 Given a person who holds the permission and captured none of it, when the decision is made, then the decision succeeds and the follow-up is created.
- TC4 Given a lot whose result is `pass` or `within_tolerance`, when the decision is made, then no approval is needed and the decider may be the person who captured the results.
- TC5 Given a person who captured only in an earlier round of a chain of three, when the decision is made, then they are still refused.
- TC6 Given the permission, when the decision is made, then it is `quality.inspection.approve`, group `transaction`, in the `permissions` list, and the route-permission test lists the decision route as needing `quality.disposition.save` (the approval is a second check inside it).
- TC7 Given the same `commandId` twice, when the decision is made, then one disposition.

**Out of scope:** an approval inbox or a separate approver (W1), concession, reopening, screens.
**Depends on:** QS23.
**Size:** about 300 lines.
**Recorded defaults:**
- This is the tech lead's reading of decision 8 and S5, which say only "a second person" and "from a person who captured none of the results". The "second person" is the person who sends the command. The v1 rule of the record (owner answer Q2) is "checks an `approve` permission and that the approver is not the person who captured the result". The controller passes `mayApprove` (the signed-in user's granted set holds the key) into the factory, because the command session does not expose permissions.
- "Captured none of the results" is read from `created_by` (the user id the write stamp stores) of `characteristic_result`, `defect_record`, `result_void`, `unit_result` and `lot_result` rows of every inspection of the request and of the requests it follows. `recorded_by_name` is a label and is not used.
- `inspectionApprove` is `quality.inspection.approve`, label "Approve further inspection of a failed lot": the permission decision 10 names for override and reopening.

## QS25: A photo attached to a defect

Part of W19 (S8).

**Usual review.**

**Why.** A defect line may have up to five photos, attached through `platform/files` as the gate and the goods receipt do. A photo belongs to its defect line and is kept as long as that line, which is never deleted. Voiding the line keeps the photo (rule 7).

**Goal:** Recording a defect with `photoFileIds` attaches each file to the new defect line in the same transaction, and the run lists a line's photo ids.
**Module:** core/quality. **Schema journal:** none (the attachment's own record columns hold the link).
**Contract:** merged (`photoFileIds` on the defect command and the defect line).
**Generator:** none.
**Files:** `core/quality/application/record-defect.ts`, `core/quality/application/defect-photos.ts` (new), `core/quality/application/read-inspection-run.ts`, `core/quality/infra/inspection-queries.ts`, `core/quality/tsconfig.build.json` and `core/quality/project.json` (the `@loomtiq/files` reference, as `core/gate` has), `core/quality/tests/integration/defect-photos.integration.spec.ts` (new), `core/quality/README.md`, `core/quality/AGENTS.md`.
**Copy this:** `core/purchasing/application/goods-receipt-photos.ts` (`attachReceiptPhotos`) and `core/purchasing/tests/integration/goods-receipt-photos.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given two available files uploaded by the caller, when a defect is recorded with their ids, then both are attached to the record `{ module: 'quality', entity: 'defect_record', id: <line id> }` and the run shows the two ids on the line in the order added.
- TC2 Given a file that is not available, not the caller's, or held by another record, when the defect is recorded, then the command is refused naming `attachments` and no defect line is stored.
- TC3 Given the same file id twice or six files, when the defect is recorded, then the contract refuses it before the command runs (the command reads `photoFileIds ?? []`).
- TC4 Given the same command sent twice, when the defect is recorded, then the files are attached once.
- TC5 Given a voided defect line, when the defect is recorded, then its photos stay attached and nothing is removed from storage; the run no longer shows the line.
- TC6 Given a run of 30 defects with photos, when the defect is recorded, then the number of statements for photos is one (the many-records read).
- TC7 Given a defect with no `photoFileIds`, when the defect is recorded, then nothing is attached and the command is as before.
- TC8 Given a photo of one tenant's file used in another tenant, when the defect is recorded, then it is refused (the files module's own check).

**Out of scope:** reading the bytes (next task), adding photos to a recorded line, a photo of a unit with no defect, the screens, a keeping time (one decision for every photo in the product).
**Depends on:** QS3, QS9.
**Size:** about 300 lines.
**Recorded defaults:** quality adds the existing `@loomtiq/files` internal reference only (no npm package). The attach runs after the defect row insert and before the audit row. A refusal from the files module (`WRITE-001` on `attachments`) is passed through unchanged.

## QS26: Reading a defect photo

Part of W19 (S8: "read through quality, with `quality.inspection.view` in the branch").

**Usual review.**

**Why.** A photo is read through quality, never by a public link, and a supplier user never sees it (ADR-0031 D5). The goods receipt serves its photos through its own route that checks the receipt is in the caller's scope; quality does the same for a defect line.

**Goal:** `GET quality/inspection-units/:inspectionUnitId/defects/:lineId/photos/:fileId` streams the file when the defect line is in the caller's branch and holds the file.
**Module:** core/quality. **Schema journal:** none.
**Contract:** merged (`capturePaths.defectPhoto`).
**Generator:** `query`.
**Files:** `core/quality/application/read-defect-photo.ts` (new), `core/quality/infra/inspection-queries.ts` (`findDefectOfBranch`), `core/quality/api/quality.controller.ts`, `core/quality/api/deps.ts` (an optional `storage`), `core/quality/api/quality.module.ts` (an optional `storage` option), `core/quality/tests/integration/defect-photo-read.integration.spec.ts` (new), `core/quality/tests/route-permissions.spec.ts`, `core/quality/README.md`.
**Copy this:** `core/purchasing/application/read-goods-receipt-photo.ts`, its route in `core/purchasing/api`, and `core/purchasing/tests/integration/goods-receipt-photo-read.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a defect line of the caller's branch with a photo, when the photo is read, then the route returns the bytes with the stored content type and name.
- TC2 Given a defect line of another branch, when the photo is read, then it is not found.
- TC3 Given a file id held by another record, or an id that is not a file of this line, when the photo is read, then it is not found.
- TC4 Given the bytes gone from storage, when the photo is read, then it is not found.
- TC5 Given a caller without `quality.inspection.view`, when the route is called, then it refuses; the route-permission test lists it.
- TC6 Given the deps have no `storage`, when the photo route is called, then it throws an `Error` naming `storage` (the host wiring task passes it).
- TC7 Given the unit id in the address and the line's own unit differ, when the photo is read, then it is not found.
- TC8 Given a voided defect line, when the photo is read, then its photo can still be read.
- TC9 Given the response, when the photo is read, then it carries the same download headers as the goods receipt's photo (`storedFileHeaders`) and no public or cacheable link.

**Out of scope:** attaching (previous task), the host passing the storage in (a host task), screens.
**Depends on:** QS25.
**Size:** about 250 lines.
**Recorded defaults:** `QualityModuleOptions.storage` and `QualityDeps.storage` are optional until the host wires them, so the host type-checks between this task and the host task; the route throws naming the option when it is missing (the pattern of the optional ports). The route takes the line in the caller's branch scope first and only then opens the attachment (`openRecordAttachment`), as the goods receipt does.

## QS27: Host: the sampling topics, the plan on the standard, the removal reasons

Part of W19 (S1, S4, S7).

**Usual review.**

**Why.** Quality never opens pack files; the host does. The standards the host lists must now carry the plan (and its table, with words), the setup must list the removal reasons, and a pack whose `sampling` block or table is wrong must stop the host at start naming the file.

**Goal:** The host reads `quality/sampling-tables.json` when it exists, runs the cross-file check, and serves each standard with its `sampling` block and resolved `samplingTable`, and the catalogue with `unitRemovalReasons`.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** merged (the standard, the setup).
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/modules/pack-source.ts`, `products/loomtiq/apps/api/src/modules/ports.ts`, `products/loomtiq/apps/api/src/modules/pack-source.spec.ts` (new), `products/loomtiq/apps/api/src/modules/apparel-quality.spec.ts`.
**Copy this:** `loadQualityPack` and `resolveDefectCatalogue` in `products/loomtiq/apps/api/src/modules/pack-source.ts`, and `products/loomtiq/apps/api/src/modules/apparel-quality.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a pack fixture whose standard has a `percentage` plan, when the pack is loaded, then the loaded standard has `sampling` with the plan and its words resolved where it has words; its parameters are unchanged.
- TC2 Given a fixture with a table, when the pack is loaded, then the standard that names it has `samplingTable` with the table's label in English and its bands.
- TC3 Given a pack with no `sampling-tables.json`, when the pack is loaded, then it loads as today.
- TC4 Given a standard that names a table that does not exist, when the pack is loaded, then loading throws naming `quality/standards.json` and the code.
- TC5 Given a table class code that `defects.json` does not list, when the pack is loaded, then loading throws, because the host calls the check (the rule itself is tested by the sampling-pack task).
- TC6 Given `unitRemovalReasons` in the defects file, when the pack is loaded, then the catalogue lists each with its English words; a missing message key throws naming the key.
- TC7 Given the apparel pack, when the pack is loaded, then it loads unchanged (no plan, no reasons): `apparel-quality.spec.ts` stays green.
- TC8 Given a plan whose `acceptance_table` standard does not use `acceptance_count`, when the pack is loaded, then loading throws naming the standard.

**Out of scope:** the tenant's numbers (their own task), any plan in the apparel pack (Q9), the pack check in CI (a tools task).
**Depends on:** QS5, QS13.
**Size:** about 300 lines.
**Recorded defaults:** the host calls `checkQualityPack(standards, defects, tables)` and throws one `Error` listing every problem, as it does for the other pack problems. A missing `sampling-tables.json` is not an error.

## QS28: Host: the tenant's sampling numbers (setting, routes, port)

Part of W19 (S1: "effective-dated tenant settings over the pack's values, as the point limits are").

**RBP reads before merge.** It is a tenant setting with its own permission.

**Why.** The three point limits are a settings group, a controller and a port that Start reads. The plan's numbers are done the same way: a group with one value for each standard, routes to read, set and clear, and the port `tenantSampling` that gives Start the numbers at the branch's business date.

**Goal:** A tenant sets, reads and clears the sampling numbers of a standard that has a plan; Start reads them through the port.
**Module:** products/loomtiq/apps/api. **Schema journal:** none (settings tables exist).
**Contract:** merged (the numbers' shapes).
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/settings/sampling-numbers.ts` (new), `products/loomtiq/apps/api/src/settings/sampling-numbers.controller.ts` (new), `products/loomtiq/apps/api/src/settings/groups.ts`, `products/loomtiq/apps/api/src/settings/settings.module.ts`, `products/loomtiq/apps/api/src/settings/tokens.ts`, `products/loomtiq/apps/api/src/modules/ports.ts` (`tenantSampling`), `products/loomtiq/apps/api/src/settings/sampling-numbers.spec.ts` (new), `products/loomtiq/apps/api/src/integration/sampling-numbers-host.integration.spec.ts` (new).
**Copy this:** `products/loomtiq/apps/api/src/settings/standard-limits.ts`, `products/loomtiq/apps/api/src/settings/standard-limits.controller.ts`, `products/loomtiq/apps/api/src/settings/standard-limits.spec.ts` and `products/loomtiq/apps/api/src/integration/standard-limits-host.integration.spec.ts`.

**Acceptance tests (unit and integration)**
- TC1 Given a standard whose plan is `percentage`, when a person with `quality.sampling-plan.edit` sets `{ percentage: "15" }`, then the setting is stored and read back with the pack's numbers beside it.
- TC2 Given `fixedCount` for a `percentage` plan, when the numbers are set or read, then the route is refused naming `numbers.fixedCount`; a number for a standard with no plan is `not found`.
- TC3 Given a change that starts later, when the numbers are set or read, then it is returned as planned and the current numbers stand until its day; clearing needs the version.
- TC4 Given a person with `quality.sampling-plan.view` only, when the numbers are set or read, then reading works and setting and clearing are refused.
- TC5 Given Start on a branch, when the numbers are set or read, then the port gives the numbers in force at the instant of the command (`at` is the stamp's instant, as the point limits' port reads it; `validFrom` is a plain date), and a tenant that set `{ percentage: "30" }` gets 12 units of 40 stored.
- TC6 Given the tenant changes its numbers after an inspection started, when the numbers are set or read, then that inspection's stored snapshot does not change.
- TC7 Given no standard of the pack has a plan, when the numbers are set or read, then the group and the routes are not declared.
- TC8 Given the switch `flaggedUnitsJoin: true`, when the numbers are set or read, then it round-trips as a boolean on the route and is stored as the text "1" in the one value.

**Out of scope:** the screen (its own task), the quality permissions' definitions (done by the settable-numbers task), a setting for each branch.
**Depends on:** QS2, QS6, QS10.
**Size:** about 380 lines.
**Recorded defaults:**
- One group `inspection_sampling_numbers` with the subject `inspection_standard`, one attribute `numbers` of kind `decimals`, tenant level only, so all numbers change and are versioned together. Its names are `percentage`, `minimum`, `maximum`, `fixed_count`, `raised_percentage`, `flagged_units`. A whole number is stored as a decimal string, and the switch as "1" or "0": the setting has no mixed kind, and one value keeps one audit entry and one effective date. The routes map to the contract's typed shape.
- The setting's `refuse` uses `problemsWith` of the settable numbers. A key left out keeps the pack's value.
- The group is declared only when a standard of the pack has a plan (as the limits group is).

## QS29: Host: file storage for defect photos, and a demo role that can approve

Part of W19 (S8; S5's second person in the demo).

**RBP reads before merge.** It changes how the host wires a module's storage and adds a demo role.

**Why.** Quality's photo route needs the object storage, as purchasing's does; its option is optional until the host passes it, so the host passes the same storage it gives purchasing and the files module. S8 says "a supplier user never sees it": a host test with a supplier principal is the proof. The demo roles list their keys, so a demo of "Hold and inspect more" on a failed lot needs a role that holds `quality.inspection.approve`.

**Goal:** `AppModule` passes the file storage to `QualityModule`, a supplier user is refused the photo route, and the demo has a `quality-lead` role with the approval and sampling-plan permissions.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** merged (the photo path).
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/app.module.ts`, `products/loomtiq/apps/api/src/app.module.spec.ts`, `products/loomtiq/apps/api/src/demo/seed-data.ts` (`demoRoles`), `products/loomtiq/apps/api/src/demo/seed.spec.ts`, `products/loomtiq/apps/api/src/integration/defect-photo-host.integration.spec.ts` (new).
**Copy this:** how `PurchasingModule.register` receives `storage: fileStorage.storage` in `products/loomtiq/apps/api/src/app.module.ts`, and `products/loomtiq/apps/api/src/integration/standard-limits-host.integration.spec.ts` for the host test.

**Acceptance tests (integration)**
- TC1 Given the host started with the in-memory storage, when a defect is recorded with an uploaded photo and the photo is read through the quality route, then the bytes come back.
- TC2 Given a user of another tenant, when the route is called, then it returns not found.
- TC3 Given a user without `quality.inspection.view`, when the route is called, then it is refused.
- TC4 Given a supplier user (portal principal), when the photo route is called, then it is refused with 403.
- TC5 Given `app.module.spec.ts`, when the quality module is built, then it has a storage (the test fails when the host leaves it out).
- TC6 Given the demo seed, when the roles are listed, then `quality-lead` holds `quality.inspection.approve`, `quality.sampling-plan.view`, `quality.sampling-plan.edit`, `quality.inspection.view` and `quality.disposition.save`, and `quality-inspector` does not hold `quality.inspection.approve`; a spec like the one for the point-limit keys pins it.

**Out of scope:** the quality code of the route, the new permissions' definitions (each is made by the task that needs it), screens.
**Depends on:** QS6, QS26, QS24.
**Size:** about 150 lines.
**Recorded defaults:** the host adds no other role. The development owner holds every catalogue key, but the demo roles are explicit key lists, so the new role is needed. The guard that refuses supplier users is the one every route has by default (ADR-0031 D5); the test proves it for this route.

## QS30: Kit: marks along a length

Part of W19 (S8: the defect position map, "a drawing in the kit first, then the 4-point page"). This is the old QA7, which the mockup plan removed on 25 Dec; its text is in `1f10e3e3:design/tasks/mockup-flows/lane-c.md`.

**Usual review.**

**Why.** INS-FourPoint and TAB-FourPoint draw "Defects along the roll, 0 to 91 m" with each defect at its metre and its points. The kit has no way to draw marks at their places along a measured length, and industry words must stay out of the kit.

**Goal:** The kit can draw marks at their places along a measured length.
**Mockup:** INS-FourPoint, TAB-FourPoint. **What differs from the mockup:** the mockup draws the points as numerals; a mark here also has its meaning in text.
**Module:** platform/ui. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `platform/ui/src/components/length-strip.tsx` (new), `platform/ui/src/components/length-strip.spec.tsx` (new), `platform/ui/src/stories/LengthStrip.stories.tsx` (new), `platform/ui/src/form/entry.ts`, `platform/ui/DESIGN.md`.
**Copy this:** `platform/ui/src/components/stacked-meter.tsx` and `platform/ui/src/components/stacked-meter.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given marks at 0, half and the whole length, when the strip is drawn, then they stand at the start, the middle and the end.
- TC2 Given two marks at the same place, when the strip is drawn, then both can be read (they are stacked or offset, none hidden).
- TC3 Given a screen reader, when the strip is drawn, then the strip is a list of place and word, and has a text form.
- TC4 Given a mark beyond the length, when the strip is drawn, then the component throws, naming the place.
- TC5 Given a length of zero or below, when the strip is drawn, then it throws naming the length.
- TC6 Given the colours of marks, when the strip is drawn, then they come from the kit's tokens and a mark's meaning is also in its text (colour is never the only sign).
- TC7 Given the screen, when a keyboard user and a screen reader use the strip, then each mark is reachable as a list item that reads its place and word.

**Out of scope:** Any word of an industry; the 4-point page that uses it (its own task).
**Depends on:** none.
**Size:** about 220 lines.
**Recorded defaults:** places and the length are decimal strings with one unit; the strip converts nothing, so the caller passes values in the same unit. It uses only `--lq-*` tokens and the pieces `DESIGN.md` names. `DESIGN.md` gets one paragraph under "Shared pieces".

## QS31: 4-point page: the defects along the roll

Part of W19 (S8). This is the old QA8.

**Usual review.**

**Why.** S8 brings the defect position map in: it only draws where each defect lies along the unit, which the defect lines already hold, so it is a screen task with no new data.

**Goal:** An inspector sees where on the roll its defects are.
**Mockup:** INS-FourPoint, TAB-FourPoint. **What differs from the mockup:** the mockup shows no way to edit a defect from the drawing; none is offered here.
**Module:** products/loomtiq/modules/fabric-inspection. **Schema journal:** none.
**Contract:** none (the defect line has `along`).
**Generator:** none.
**Files:** `products/loomtiq/modules/fabric-inspection/ui/defects-along-roll.tsx` (new), `products/loomtiq/modules/fabric-inspection/ui/defects-along-roll.spec.tsx` (new), `products/loomtiq/modules/fabric-inspection/ui/capture-screen.tsx`, `products/loomtiq/modules/fabric-inspection/ui/tablet-layout.tsx`, `products/loomtiq/modules/fabric-inspection/ui/capture-screen.stories.tsx`, catalogue keys `inspection.capture.along.*` in `platform/i18n/src/en.ts`.
**Copy this:** `products/loomtiq/modules/fabric-inspection/ui/defects-table.tsx` for the figures it reads, and `products/loomtiq/modules/fabric-inspection/ui/capture-screen.spec.tsx` for the test layout.

**Acceptance tests (unit)**
- TC1 Given defects at 12 m and 60 m on a roll of 80 m, when the page shows, then both are marked at their metre with their points.
- TC2 Given a unit whose quantity is not a length, when the page shows, then the drawing says that the length is missing.
- TC3 Given a voided defect, when the page shows, then it is not marked.
- TC4 Given a defect whose `along` is in another length unit (yards), when the page shows, then it is placed by the unit table's exact factor.
- TC5 Given a defect with no `along`, when the page shows, then it is listed under the drawing as "No place given".
- TC6 Given the finished page on a desktop and a tablet, when the page shows, then both pictures are on the issue and match INS-FourPoint and TAB-FourPoint.

**Out of scope:** Photos on a defect and the chosen sample (their own tasks), editing a defect from the drawing. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS30.
**Size:** about 220 lines.
**Recorded defaults:** the strip's length is the unit's recorded `actual_length` (the standard names it as `lengthCharacteristic`; the strip's length is the unit view's `quantity` when its unit is a length (a roll's own quantity), and the run needs no new field). The points come from the defect's severity class code through the standard's class words already shown in the table.

## QS32: Quality screens: the sample, and taking a unit out

Part of W19 (S2, S4).

**Usual review.**

**Why.** The unit pickers of both capture screens need to show where each unit came from and let an inspector take one out with a reason. Both screens are built from parts of `core/quality/ui`, so the shared parts, and the port methods behind them, come first.

**Goal:** `core/quality/ui` has the port method to take a unit out (HTTP and in-memory), a chip that says where a unit came from, a dialog to take one out, and a one-line summary of the sample.
**Mockup:** INS-FourPoint, TAB-FourPoint. **What differs from the mockup:** the mockups say "rolls"; the parts use the standard's unit word. They draw no sample chips or take-out dialog.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged (the sample on the run, `removeSampleUnitSchema`, the reasons).
**Generator:** `screen`.
**Files:** `core/quality/ui/sample-chip.tsx` (new), `core/quality/ui/take-out-unit-dialog.tsx` (new), `core/quality/ui/sample-summary.ts` (new), `core/quality/ui/quality-inspection-api.ts`, `core/quality/ui/http-inspection-api.ts`, `core/quality/ui/memory-inspection-api.ts`, `core/quality/ui/inspection-sample.ts`, `core/quality/ui/index.ts`, `core/quality/ui/sample-parts.spec.tsx` (new), stories, catalogue keys `quality.sample.*`.
**Copy this:** `core/quality/ui/void-reading-dialog.tsx` (a dialog that asks for a reason and sends one command) and `core/quality/ui/http-inspection-api.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a unit with origin `plan`, `flag`, `failed_unit` or `inspector`, then the chip shows the words of that origin; a unit with no origin shows "Not in the sample" only when the run has a sample.
- TC2 Given a run with no sample, when the part shows, then no chip is shown.
- TC3 Given the dialog opened for a unit, when the part shows, then it lists the pack's reasons; with none listed it is off and says so; a unit with results or one that joined by a rule is off with the reason the server would give.
- TC4 Given a reason chosen and the dialog confirmed, when the part shows, then one command is sent with a `commandId` made once per intent and reused on a retry, and the answer's replacement unit is named in the dialog's result.
- TC5 Given a refusal from the server, when the part shows, then its words show and the dialog stays open.
- TC6 Given the summary of a sample, when the part shows, then it reads "Sample 4 of 40 · plan: 10 percent, minimum 4 · raised to 30 percent after a failed unit" with the plan's numbers in the words, the standard's unit name, and no industry word of its own.
- TC7 Given the HTTP port, when the part shows, then `removeSampleUnit` posts to `/v1/quality/inspection-units/{id}/sample-removal`; the in-memory port removes the unit from its sample and picks the next.
- TC8 Given the screen, when the dialog is opened and closed with a keyboard, then focus moves into it and back, and a chip's meaning is in its text as well as its colour.
- TC9 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-FourPoint, TAB-FourPoint, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the two capture screens that use these parts (their own tasks), the decision page, photos. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS1, QS13, QS18.
**Size:** about 370 lines.
**Recorded defaults:** all words are neutral and in the catalogue; the unit's name comes from the standard's `unitLabel`. The take-out action needs `canCapture` (the screen passes `quality.inspection.save`).

## QS33: 4-point capture: the sample in the unit picker

Part of W19 (S2, S4; INS-FourPoint "Scan next roll").

**Usual review.**

**Why.** With a plan the inspector should see which rolls to inspect, where each came from, and how far the sample has got, without losing the ability to scan any roll. A roll that cannot be found is taken out with a reason.

**Goal:** The 4-point unit picker lists the sample first with its chips and progress, collapses the other units, and offers "Take out" for a unit that may be taken out.
**Mockup:** INS-FourPoint ("Scan next roll"), TAB-FourPoint. **What differs from the mockup:** the mockups show no sample, chip or take-out; the units outside the sample are collapsed.
**Module:** products/loomtiq/modules/fabric-inspection. **Schema journal:** none.
**Contract:** merged.
**Generator:** none.
**Files:** `products/loomtiq/modules/fabric-inspection/ui/unit-picker.tsx`, `products/loomtiq/modules/fabric-inspection/ui/tablet-layout.tsx`, `products/loomtiq/modules/fabric-inspection/ui/capture-screen.tsx`, `products/loomtiq/modules/fabric-inspection/ui/use-capture-commands.ts`, `products/loomtiq/modules/fabric-inspection/ui/capture.sample.ts`, `products/loomtiq/modules/fabric-inspection/ui/capture-sample.spec.tsx` (new), `products/loomtiq/modules/fabric-inspection/ui/capture-screen.stories.tsx`, catalogue keys `inspection.capture.sample.*`.
**Copy this:** `products/loomtiq/modules/fabric-inspection/ui/unit-picker.tsx` and `products/loomtiq/modules/fabric-inspection/ui/capture-screen.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given a run with a sample, when the picker shows, then the picker lists the sample units first, each with its chip and state, and the units outside it under "Other units", collapsed.
- TC2 Given a scan of a unit outside the sample, then it is selected (it joins the sample when the first line is recorded).
- TC3 Given a unit taken out, when the picker shows, then it is shown struck through with its reason, and cannot be selected.
- TC4 Given "Take out" on a unit with no lines and no rule that put it in, when the picker shows, then the dialog opens, and after it the replacement appears in the list.
- TC5 Given a unit with lines, a finished unit, or one that joined by a flag or a failed unit, when the picker shows, then "Take out" is off with its reason.
- TC6 Given a run with no sample, when the picker shows, then the picker is as it is today.
- TC7 Given a skipped plan, when the picker shows, then the picker says "No sample: this request has no handling units" and lists the units as today.
- TC8 Given the tablet layout, when the picker shows, then the same list and the same actions show.
- TC9 Given a person who cannot capture, when the picker shows, then "Take out" is not offered.
- TC10 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-FourPoint, TAB-FourPoint, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the characteristic screen's list (its own task), photos, decision page. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS32.
**Size:** about 260 lines.
**Recorded defaults:** the sample progress line comes from `sample-summary` of the quality ui. A unit's "Take out" is offered only when `sampleOrigin` is `plan` or `inspector`, it has no lines and is open.

## QS34: Characteristic capture: the sample in the unit list

Part of W19 (S2, S4).

**Usual review.**

**Why.** The screen for `characteristic_limits` standards has its own unit list. A plan applies to its inspections too so it needs the same chips and "Take out".

**Goal:** The characteristic capture screen's unit list shows the sample as the 4-point picker does.
**Mockup:** none draws this screen; it follows the picker of INS-FourPoint. **What differs from the mockup:** there is no mockup to differ from.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged.
**Generator:** none.
**Files:** `core/quality/ui/characteristic-units.ts`, `core/quality/ui/characteristic-capture-screen.tsx`, `core/quality/ui/characteristic-unit-work.tsx`, `core/quality/ui/characteristic-capture-sample.spec.tsx` (new), `core/quality/ui/characteristic-capture-screen.stories.tsx`.
**Copy this:** `core/quality/ui/characteristic-units.ts` and its screen's existing spec.

**Acceptance tests (unit)**
- TC1 Given a run with a sample, when the list shows, then the sample units list first with chips, and others collapsed.
- TC2 Given a unit taken out, when the list shows, then it is struck through with its reason and cannot be chosen.
- TC3 Given "Take out" on a removable unit, when the list shows, then the shared dialog opens and the replacement shows after.
- TC4 Given a run with no sample, when the list shows, then the list is as today.
- TC5 Given a skipped plan, when the list shows, then the screen says so.
- TC6 Given a person who cannot capture, when the list shows, then no "Take out".
- TC7 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside none draws this screen; it follows the picker of INS-FourPoint, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the 4-point screen (its own task), decision page, photos. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS32.
**Size:** about 200 lines.
**Recorded defaults:** it uses the chip, dialog and summary of the shared quality ui parts unchanged.

## QS35: Decision page: the sample figures

Part of W19 (S2, S6; INS-Decision "Rolls inspected 12 / 40, plan: 10%, min 4, raised to 30% after a fail").

**Usual review.**

**Why.** The decision page shows how many units were inspected out of the lot, the plan behind it, and whether it was raised after a fail; for a follow-up round it says which round it is. The units that were not inspected are named by count, as the mockup does ("28 rolls not inspected").

**Goal:** The decision page shows the sample figure and the round, and counts the units not inspected.
**Mockup:** INS-Decision. **What differs from the mockup:** the mockup says "rolls inspected"; here the standard's unit word. Its shade, GSM and shrinkage columns are W11.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged.
**Generator:** none.
**Files:** `core/quality/ui/decision-tiles.tsx`, `core/quality/ui/decision-header-facts.ts`, `core/quality/ui/test-results-card.tsx`, `core/quality/ui/disposition-screen.tsx`, `core/quality/ui/quality-decision-sample.ts`, `core/quality/ui/decision-sample-figures.spec.tsx` (new), `core/quality/ui/disposition-screen.stories.tsx`, catalogue keys `quality.disposition.sample.inspected`, `quality.disposition.sample.plan`, `quality.disposition.sample.raised`, `quality.disposition.sample.round` and `quality.disposition.sample.notInspected` (the words come from these keys with parameters).
**Copy this:** `core/quality/ui/decision-header-facts.ts` and `core/quality/ui/decision-header-facts.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a finished run with 12 of 40 units inspected under a plan of 10 percent with minimum 4, raised after a fail, when the page shows, then the tile reads "12 of 40 units inspected · plan: 10 percent, minimum 4 · raised to 30 percent after a failed unit".
- TC2 Given a run with no plan, when the page shows, then the tile reads the number inspected out of the lot, as it does today.
- TC3 Given a follow-up round (round 2, 4 further units), when the page shows, then the tile adds "Round 2: 4 further units asked for" and the count includes every round.
- TC4 Given 28 units with no result, when the page shows, then the results card ends with "28 units not inspected".
- TC5 Given a skipped plan, when the page shows, then the tile says there was no sample.
- TC6 Given a request with no inspection, when the page shows, then nothing about a sample shows.
- TC7 Given the first round of a lot that has a follow-up, when the page shows, then it reads as before.
- TC8 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-Decision, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the new decision choice (next task), the mockup's approvals panel (W1). Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS3, QS18.
**Size:** about 220 lines.
**Recorded defaults:** the page reads the run it already loads. Words are neutral ("units", the standard's unit name where it is shown). The plan's numbers are the stored plan's, not the pack's current ones.

## QS36: Decision page: "Hold and inspect more"

Part of W19 (S5, INS-Decision "Hold and re-inspect: inspect 30% more rolls before deciding").

**Usual review.**

**Why.** The decision page already lists "Hold and inspect more" as a choice that cannot be made yet. With `inspect_more` it can. The inspector says how many further units; for a lot that failed, only a person with `quality.inspection.approve` who captured none of the results can send it, and the page says so up front.

**Goal:** The choice "Hold and inspect more" sends `inspect_more` with the number of further units, shows what it does, and links to the follow-up request.
**Mockup:** INS-Decision ("Hold and re-inspect"). **What differs from the mockup:** the mockup offers "30% more rolls"; the record decides a number of further units. The concession and the approvals panel are W1.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged (`inspect_more`, `furtherUnits`, `followUpRequestId`, `second_person_needed`).
**Generator:** none.
**Files:** `core/quality/ui/disposition-options.ts`, `core/quality/ui/decision-form.tsx`, `core/quality/ui/inspect-more-field.tsx` (new), `core/quality/ui/decision-effect.tsx`, `core/quality/ui/decision-effect-rows.ts`, `core/quality/ui/disposition-screen.tsx`, `core/quality/ui/quality-read-api.ts`, `core/quality/ui/memory-quality-api.ts`, `core/quality/ui/inspect-more.spec.tsx` (new), `core/quality/ui/disposition-options.spec.ts`, catalogue keys `quality.disposition.inspectMore.*`.
**Copy this:** `core/quality/ui/decision-form.tsx` (the reject reason handling) and `core/quality/ui/disposition-options.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a finished inspection with units left, when the choice is used, then "Hold and inspect more" can be chosen and shows a field "Further units" with the number left as its largest value.
- TC2 Given 5 entered and the decision sent, when the choice is used, then the command has `action: 'inspect_more'`, `furtherUnits: 5`, no unit actions, a `commandId` made once per intent and reused on a retry.
- TC3 Given the lot failed and the person may not approve (`canApprove` false; the server rule is in the second-person task), when the choice is used, then the choice is off with the reason "Ask a quality lead who took no part in the inspection."
- TC4 Given a refusal `second_person_needed` from the server, when the choice is used, then the words show at the choice.
- TC5 Given every unit has a result, when the choice is used, then the choice is off with the reason.
- TC6 Given the effect panel, when the choice is used, then it says that nothing moves, that N further units are asked for, and that a new request follows.
- TC7 Given the answer with `followUpRequestId`, when the choice is used, then the screen offers a link to that request through a callback (the web builds the address).
- TC8 Given a zero, a blank, or a number above the units left, when the choice is used, then the field is refused before sending, naming the maximum.
- TC9 Given the other choices, when the choice is used, then they behave exactly as before.
- TC10 Given the screen, when the disabled choice is read by a screen reader, then it names its reason in text.
- TC11 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-Decision, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the web's address for the link and the user's permission flags (the web wiring task), the concession choice (W1). Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS23, QS21, QS35, QS24.
**Size:** about 380 lines.
**Recorded defaults:** `hold` becomes a decidable choice whose action is `inspect_more`. The screen gets `canApprove` and `onFollowUp` props. Units left is the units with no finished result in any round, read from the run (units with `earlierResult` or a finished state do not count).

## QS37: Worklist and start for a follow-up round

Part of W19 (S6: "this narrows D2 for a follow-up: its standard is not chosen again").

**Usual review.**

**Why.** A follow-up request appears on the worklist like any other. The card should say it is round 2 of a lot, and Start must not offer a choice of standard: the server refuses another one.

**Goal:** A follow-up's card shows its round, and the Start dialog uses the earlier round's standard without asking.
**Mockup:** INS-Worklist. **What differs from the mockup:** the mockup draws no round chip.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged (`round`, `previousRequestId` on the row).
**Generator:** none.
**Files:** `core/quality/ui/worklist-card-lines.ts`, `core/quality/ui/worklist-card.tsx`, `core/quality/ui/start-inspection-dialog.tsx`, `core/quality/ui/follow-up-standard.ts` (new), `core/quality/ui/follow-up-round.spec.tsx` (new), catalogue keys `quality.worklist.round.*`.
**Copy this:** `core/quality/ui/worklist-card-lines.ts` with `core/quality/ui/worklist-card-lines.spec.ts`, and `core/quality/ui/start-inspection-dialog.tsx`.

**Acceptance tests (unit)**
- TC1 Given a row with `round` 2, when the card shows, then the card shows "Round 2" and the number of the request it follows.
- TC2 Given a row with no `round`, or round 1, when the card shows, then the card is as today.
- TC3 Given Start on a follow-up, when the card shows, then the dialog shows the earlier round's standard as fixed text and sends its code; no choice is offered.
- TC4 Given the earlier request's run cannot be read, when the card shows, then the dialog says so and sends nothing.
- TC5 Given Start on a request that follows an `adjust` decision (round 1), when the card shows, then the standard is chosen as today.
- TC6 Given a refusal `standard_fixed_by_round`, when the card shows, then its words show.
- TC7 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-Worklist, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the decision page, the server's rule. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS3, QS20.
**Size:** about 250 lines.
**Recorded defaults:** the dialog reads the earlier standard from `api.run(previousRequestId)` (it returns the standard's code and label), so no new contract field is needed. The `round` field decides whether the dialog is for a follow-up; an absent `round` is round 1.

## QS38: Quality screens: photos on a defect

Part of W19 (S8).

**Usual review.**

**Why.** The photo of a defect is taken on the capture screen (the web app on a tablet; the handheld follows, Q8). Both the 4-point page and any other capture screen need the same control: pick or take up to five photos, see each upload, and open the saved ones.

**Goal:** `core/quality/ui` has a photo control for a defect that uses the kit's `PhotoCapture`, the port method that stores a photo, and the list of saved photos of a defect line.
**Mockup:** INS-FourPoint ("Photo"), TAB-FourPoint. **What differs from the mockup:** the mockups show one photo button; here up to five with retry and a pending state.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged (`photoFileIds`, `capturePaths.defectPhoto`).
**Generator:** `screen`.
**Files:** `core/quality/ui/defect-photos.tsx` (new), `core/quality/ui/defect-photo-links.tsx` (new), `core/quality/ui/upload-defect-photo.ts` (new), `core/quality/ui/quality-inspection-api.ts` (`uploadPhoto`), `core/quality/ui/http-inspection-api.ts`, `core/quality/ui/memory-inspection-api.ts`, `core/quality/ui/index.ts`, `core/quality/ui/defect-photos.spec.tsx` (new), catalogue keys `quality.defect.photos.*`.
**Copy this:** `core/gate/ui/visit-photos.tsx` (the kit's `PhotoCapture` with an upload function and a limit) and `core/purchasing/ui/upload-photo.ts`.

**Acceptance tests (unit)**
- TC1 Given a photo picked, when the control is used, then it uploads through the port, shows its progress and, once stored, its file id is in the control's value.
- TC2 Given five photos, when the control is used, then a sixth is refused with the limit words (the limit is five).
- TC3 Given an upload that fails, when the control is used, then the row offers a retry and the control reports that an upload is pending until it is resolved.
- TC4 Given a saved defect line with photos, when the control is used, then the links list opens each at `capturePaths.defectPhoto` with the unit id, line id and file id.
- TC5 Given no `uploadPhoto` on the port, when the control is used, then the control is off and says why.
- TC6 Given the control disabled (a finished unit), when the control is used, then nothing can be added.
- TC7 Given the HTTP port, when the control is used, then it stores a photo through the kit's three upload steps and answers the attachment id and name; the in-memory port keeps the bytes in memory.
- TC8 Given the screen, when an upload starts, fails and is retried, then each state is announced in text.
- TC9 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-FourPoint, TAB-FourPoint, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the 4-point page's use of it (next task), a camera of the handheld, a photo of a unit with no defect. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS3, QS25, QS26.
**Size:** about 330 lines.
**Recorded defaults:** the limit shown is the contract's `qualityLimits.defectPhotosMax`. The size limit is the host's upload policy and is shown from the server's refusal words.

## QS39: 4-point capture: the photo on a defect

Part of W19 (S8; INS-FourPoint "Photo", TAB-FourPoint).

**Usual review.**

**Why.** The add-defect form and the tablet defect pad draw a "Photo" control, and the defects table has a "Photo" column. Today there is none.

**Goal:** The 4-point page lets the inspector add photos to a defect as it is recorded, and shows each recorded defect's photos.
**Mockup:** INS-FourPoint, TAB-FourPoint. **What differs from the mockup:** the mockups show one photo button and no count column; here up to five and a count.
**Module:** products/loomtiq/modules/fabric-inspection. **Schema journal:** none.
**Contract:** merged.
**Generator:** none.
**Files:** `products/loomtiq/modules/fabric-inspection/ui/add-defect-card.tsx`, `products/loomtiq/modules/fabric-inspection/ui/tablet-defect-pad.tsx`, `products/loomtiq/modules/fabric-inspection/ui/defect-draft.ts`, `products/loomtiq/modules/fabric-inspection/ui/use-capture-commands.ts`, `products/loomtiq/modules/fabric-inspection/ui/defects-table.tsx`, `products/loomtiq/modules/fabric-inspection/ui/capture-defect-photos.spec.tsx` (new), `products/loomtiq/modules/fabric-inspection/ui/capture-screen.stories.tsx`, catalogue keys `inspection.capture.defect.photo*`.
**Copy this:** `products/loomtiq/modules/fabric-inspection/ui/add-defect-card.tsx` and `products/loomtiq/modules/fabric-inspection/ui/capture-defects.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given a defect with two photos stored, when "Add" is pressed, then the record command carries both ids and the draft is cleared.
- TC2 Given a photo still uploading, when the form is used, then "Add" is off with the reason "A photo is still uploading."
- TC3 Given the tablet pad, when the form is used, then the same control and the same command.
- TC4 Given recorded defects, when the form is used, then the table's "Photo" column shows the count and opens each photo.
- TC5 Given a voided defect, when the form is used, then it is not listed, as before.
- TC6 Given a port with no `uploadPhoto`, when the form is used, then the form is as today and the control says why it is off.
- TC7 Given a finished unit, when the form is used, then no photo control.
- TC8 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-FourPoint, TAB-FourPoint, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** adding photos to a recorded defect, the length strip (its own task). Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS33, QS38.
**Size:** about 260 lines.
**Recorded defaults:** the draft holds the photo file ids; adding clears them. A refused add keeps them.

## QS40: Standards page: the sampling part

Part of W19 (S1; INS-Standards "Sampling" column, "Rolls to inspect", "Selection", "If any roll fails", "Preview").

**Usual review.**

**Why.** The standards page of the plan (QA9) turns sampling off with its reason. The amendment brings the plan in: a quality lead should read the sampling rule of each standard, the numbers in force (the pack's, or the tenant's), and what a lot of a given size would sample.

**Goal:** The standards page shows each standard's sampling rule, the table's bands for a table plan, the numbers in force with their source, and a preview of a lot's sample.
**Mockup:** INS-Standards. **What differs from the mockup:** the mockup's "Hold lot", edit panel, drafts and versions are not here (W12); the preview shows counts, not unit names.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged (the standard's plan and table, the numbers' read).
**Generator:** `screen`.
**Files:** `core/quality/ui/standards-sampling.tsx` (new), `core/quality/ui/sampling-preview.ts` (new), `core/quality/ui/standards-screen.tsx` (made by QA9) (the file QA9 adds), `core/quality/ui/sampling-numbers-api.ts` (new: the read port), `core/quality/ui/http-sampling-numbers-api.ts` (new), `core/quality/ui/memory-sampling-numbers-api.ts` (new), `core/quality/ui/standards-sampling.spec.tsx` (new), stories, catalogue keys `quality.standards.sampling.*`.
**Copy this:** `products/loomtiq/modules/fabric-inspection/ui/point-limits-screen.tsx` for the layout and `core/quality/ui/http-inspection-api.ts` for a read port.

**Acceptance tests (unit)**
- TC1 Given a standard with a `percentage` plan, when the page shows, then the Sampling column reads "10 percent of units, minimum 4", the selection reads "Every nth unit", and "If any unit fails" reads "Raise to 30 percent and check again".
- TC2 Given a tenant who set 15 percent, when the page shows, then 15 shows as the number in force with "Set for your company" and the pack's 10 beside it.
- TC3 Given a table plan, when the page shows, then the table's bands list lot size, sample size and accept and reject numbers for each class.
- TC4 Given the preview of a 40-unit lot, when the page shows, then it reads "Inspect 4 units. If one fails: 12 units." from the same pure functions Start uses (counts, not unit names).
- TC5 Given a standard with no plan, when the page shows, then it reads "No sampling: the inspector picks the units; at least N" with the standard's `minimumUnits`.
- TC6 Given the switch for flagged units, when the page shows, then it shows on or off with its source.
- TC7 Given "Hold lot" and "New standard", when the page shows, then they are not offered here; their turn-off words stay as QA9 has them.
- TC8 Given the numbers' read fails, when the page shows, then the pack's plan still shows and the page says the tenant's numbers could not be read.
- TC9 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-Standards, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** changing the numbers (next task), editing or publishing a standard (W12). Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QA9, QS27, QS28.
**Size:** about 340 lines.
**Recorded defaults:** the preview shows counts only; unit names would imply a seed that belongs to a request. The page words are neutral; industry words come from the standard's own labels.

## QS41: Standards page: change the tenant's numbers

Part of W19 (S1: the tenant's numbers, with a permission of their own).

**Usual review.**

**Why.** The numbers of a plan are the tenant's to set. The point limits have a page with a form, a planned change and a clear action; the plan's numbers need the same on the standards page.

**Goal:** A person with `quality.sampling-plan.edit` sets, plans and clears the numbers of a standard's plan.
**Mockup:** INS-Standards. **What differs from the mockup:** only the numbers can be changed; drafts, versions and publishing are W12.
**Module:** core/quality (ui). **Schema journal:** none.
**Contract:** merged.
**Generator:** none.
**Files:** `core/quality/ui/sampling-numbers-form.tsx` (new), `core/quality/ui/sampling-numbers-draft.ts` (new), `core/quality/ui/standards-sampling.tsx` (made by the standards sampling task), `core/quality/ui/sampling-numbers-api.ts` (made by the standards sampling task), `core/quality/ui/http-sampling-numbers-api.ts` (made by the standards sampling task), `core/quality/ui/memory-sampling-numbers-api.ts` (made by the standards sampling task), `core/quality/ui/sampling-numbers-form.spec.tsx` (new), stories, catalogue keys `quality.standards.sampling.edit.*`.
**Copy this:** `products/loomtiq/modules/fabric-inspection/ui/limits-form.tsx`, `products/loomtiq/modules/fabric-inspection/ui/limits-draft.ts`, `products/loomtiq/modules/fabric-inspection/ui/use-limits-change.ts` and `products/loomtiq/modules/fabric-inspection/ui/point-limits-screen.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given the form, when the form is used, then it offers only the numbers the plan has (a `fixed` plan shows the count, a `percentage` plan the percentage, minimum and maximum), and the switch for flagged units.
- TC2 Given 15 entered and saved, when the form is used, then one command is sent with `version` null, a start date and a `commandId` made once per intent.
- TC3 Given a number the server refuses, when the form is used, then its words show at the field.
- TC4 Given a planned change, when the form is used, then it shows with its date and cannot be replaced before it is cleared.
- TC5 Given "Back to the pack's numbers", when the form is used, then clear is sent with the version.
- TC6 Given a person without the edit permission, when the form is used, then the form is off with the reason and the numbers are read-only.
- TC7 Given a conflict (version moved), when the form is used, then the form reads again and says so.
- TC8 Given a value left blank, when the form is used, then it is sent as left out, so the pack's stands for it.
- TC9 Given the screen, when the form is used with a keyboard, then each field has its label and each refusal is read at its field.
- TC10 Given the finished screen built from its story with fixture data (no demo pack has a plan or removal reasons), when it is set beside INS-Standards, then the picture is on the issue and the differences listed above are the only ones.

**Out of scope:** the host and the contract (merged), standards as a whole (W12). Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS40, QS28.
**Size:** about 350 lines.
**Recorded defaults:** all numbers are saved together, as the limits are. A blank field means "keep the pack's".

## QS42: Web: approval, photos and the follow-up link reach the decision and capture pages

Part of W19.

**Usual review.**

**Why.** The screens take permissions and ports as props. The web app owns the session, the routes and the http ports, so it must hand each page what it needs: whether the user may approve a further inspection, the photo upload, and the address of the follow-up request after "Hold and inspect more".

**Goal:** The decision and inspection pages of the web app pass the approval flag and the photo upload, and the decision page opens the follow-up request.
**Module:** products/loomtiq/apps/web. **Schema journal:** none.
**Contract:** merged.
**Generator:** none.
**Mockup:** INS-Decision, INS-FourPoint, TAB-FourPoint. **What differs from the mockup:** the mockup's approvals panel and per-roll shade and GSM columns are other parts (W1, W11); the choice offers a number of further units, not "30% more".
**Files:** `products/loomtiq/apps/web/src/modules/quality/disposition-page.tsx`, `products/loomtiq/apps/web/src/modules/quality/inspection-page.tsx`, `products/loomtiq/apps/web/src/modules/quality/after-decision-links.tsx`, `products/loomtiq/apps/web/src/modules/quality/sampling-wiring.spec.tsx` (new), `products/loomtiq/apps/web/src/modules/registry.parity.spec.ts`.
**Copy this:** `products/loomtiq/apps/web/src/modules/quality/disposition-page.tsx` (how `allows(menu, key)` becomes a prop) and `products/loomtiq/apps/web/src/modules/quality/point-limits-page.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given a user with `quality.inspection.approve`, when the decision page is built, then the screen gets `canApprove` true; without it, false.
- TC2 Given the inspection page, when the capture screens are built, then they get an `uploadPhoto` that stores through the files routes.
- TC3 Given a decision of `inspect_more`, when the page shows its answer, then it offers a link to the follow-up request at the same address the worklist opens a request at.
- TC4 Given the parity test of routes and permissions, when it runs, then it stays green with the new keys.
- TC5 Given a user with none of the new permissions, when any quality page is opened, then it works as before.
- TC6 Given the finished pages built from their stories with fixture data (no demo pack has a plan), when they are set beside INS-Decision (with "Hold and inspect more"), INS-FourPoint and TAB-FourPoint (sample, photo), then the pictures are on the issue and the differences above are the only ones.

**Out of scope:** the standards page (its own web task), new routes (none are needed), the screens' own code. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS36, QS39.
**Size:** about 170 lines.
**Recorded defaults:** no new route and no new menu entry.

## QS43: Web: sampling numbers reach the standards page

Part of W19. This is the standards-page half of the web wiring, split off so that no Phase 1 task depends on it.

**Usual review.**

**Why.** The standards page of QA10 holds the sampling part and its form (made by the standards tasks). The web app must hand it the numbers' port and whether the user may change them.

**Goal:** The standards page passes the sampling-numbers port and the edit flag.
**Module:** products/loomtiq/apps/web. **Schema journal:** none.
**Contract:** merged.
**Generator:** none.
**Mockup:** INS-Standards. **What differs from the mockup:** only the numbers can be changed here; drafts, versions and publishing are W12, and "Hold lot" is not offered.
**Files:** `products/loomtiq/apps/web/src/modules/quality/standards-page.tsx` (made by QA10), `products/loomtiq/apps/web/src/modules/quality/standards-sampling-wiring.spec.tsx` (new), `products/loomtiq/apps/web/src/modules/registry.parity.spec.ts`.
**Copy this:** `products/loomtiq/apps/web/src/modules/quality/point-limits-page.tsx` and `products/loomtiq/apps/web/src/modules/quality/point-limits-page.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given a user with `quality.sampling-plan.edit`, when the standards page is built, then the form is offered; with only `quality.sampling-plan.view`, the numbers are read-only; with neither, the numbers' part is hidden.
- TC2 Given the parity test of routes and permissions, when it runs, then it stays green.
- TC3 Given a user with none of the new permissions, when the standards page is opened, then it works as QA10 left it.
- TC4 Given the finished page built from its story with fixture data, when it is set beside INS-Standards, then the picture is on the issue and the differences above are the only ones.

**Out of scope:** new routes (none), the screens' own code. Screens use `@loomtiq/ui` only (rule 9).
**Depends on:** QS41, QA10.
**Size:** about 120 lines.
**Recorded defaults:** no new route and no new menu entry.

## Notes for the tech lead
**Migration turns of `core/quality`.** The latest merged migration is `0015_request_stock_key_lot.sql`.
- 0016 and 0017: QS8 (W19). 0016 holds the table, the columns, the two action checks and the source-line keys; 0017 holds the row-level security of the new table. QS8 depends on contract tasks only, so no Mockup or Next task is ahead of it.
- 0018: QA3 (the assignment column), which moves behind QS8. MG16 (the outbox) and MG18 (the supplier figures) follow QA3, in the order the plan already has, and take the numbers after it.
- No other W19 task changes a table: photos attach through `platform/files` and the tenant's numbers use the existing settings tables.

**Existing plan tasks that must change**
- QA1 (acceptance-count method): its parameters name each class as `classes: { <classCode>: { accept, reject } }` (whole numbers). For a standard whose plan is `acceptance_table`, `accept` and `reject` may be left out of the pack parameters; QS12 fills them at Start from the table row. QA1's "Out of scope" line ("Choosing numbers from the lot size ... need sampling (W19)") now points to QS12. Its AC4 and AC5 (overlapping numbers, unknown class) apply after the row is filled.
- QA3 (assign a request): its "Order against other work" line becomes "Quality migration turn: after QS8 (0016 and 0017); it takes 0018, before MG16 and MG18". Nothing else in QA3 changes.
- QA7 and QA8: no longer in lane C (commit `f25a6e65` removed them). They are drafted again as QS30 and QS31 from the text in commit `1f10e3e3`. Do not restore them in lane C.
- QA9 (standards screen): AC3 loses "Sampling" ("Sampling, New standard, Save draft and Publish: each is turned off"), and "Out of scope: Sampling (W19)" points to QS40 and QS41. QS40 changes `core/quality/ui/standards-screen.tsx`, the file QA9 makes (it is in `core/quality/ui`, not in the edition module): build QA9 first.
- QA10 (standards page): nothing in its own page changes; QS43 adds the sampling props to it.
- MG16 and MG18: their "Order against other work" lines say "Quality migration turn: after QA3" (MG16) and "after MG16" (MG18); both stay, and the plan's text says these come after QS8 as well. MG17 changes `core/quality/application/decide-disposition.ts` too (QS23 and QS22 change it): one at a time.
- `design/mockup-flows-plan.md` line 261 ("three in quality (QA3, then MG16, then MG18). The texts of PR 1733 will bring more, which take their turn after these") becomes "four in quality: QS8 of W19, then QA3, MG16, MG18".
- `waiting.md` W19 and the plan's sections 5 and 7: replace the question list with these tasks once they are opened. INS-FourPoint and TAB-FourPoint rows: add QS31, QS33, QS39. INS-Decision: QS35, QS36. INS-Standards: QS40, QS41.
- Hot files that take one task at a time: `core/contracts/src/quality-capture.ts`, `quality-request.ts`, `quality-result.ts` (QA2, QS1, QS3); `core/quality/application/start-inspection.ts` (QS10, QS11, QS12, QS20); `core/quality/application/decide-disposition.ts` (QS22, QS23, QS24, and MG17); `core/quality/application/finish-inspection.ts` (QS16, QS17, QS21); `core/quality/application/finish-unit.ts` (QS15, QS17); `core/quality/application/read-inspection-run.ts` (QS18, QS21, QS25); `core/quality/api/quality.controller.ts` (QS13, QS24, QS26); `core/quality/infra/sample-repository.ts` (QS10, QS13, QS14, QS15, QS16: a chain); `core/quality/ui/index.ts`, `quality-inspection-api.ts`, `http-inspection-api.ts`, `memory-inspection-api.ts` (QS32, QS38); `core/quality/ui/disposition-screen.tsx` (QS35, QS36); `core/quality/ui/standards-sampling.tsx` (QS40, QS41); `core/quality/ui/worklist-card*.ts` (QA6, QS37); in the edition module `ui/capture-screen.tsx`, `ui/tablet-layout.tsx`, `ui/use-capture-commands.ts` (QS31, then QS33, then QS39).

**Decisions the record does not state** (for the CTO office to approve with the batch)
- Percentage size: exact decimal, rounded up, then the minimum, then the maximum, then the lot size. Systematic pick: step = whole part of pool ÷ count, first place seeded in [0, step). Seed text `<requestId>:<lotCode>`. The generator (xmur3 into mulberry32) is written in the domain. The pick works on the stored `position`, never on the label. `quality-design.md` §4.3 says only "rounded up, with a minimum and an optional maximum" and "ordered by code, generator seeded by the request id".
- One append-only event table `inspection_sample_unit` (`joined` or `taken_out`) holds the sample and the removals, so the amendment's one new table stays one. Three columns the record's Consequences do not list: `inspection.sampling_snapshot`, `inspection_unit.pieces_checked`, `disposition.further_units`.
- Removal reasons are an optional list `unitRemovalReasons` in the existing `defects` topic. A pack that lists none cannot take a unit out.
- A unit "has a result" for S4 when it has any measurement or defect line (voided or not) or a unit result. A unit outside the sample that gets a first line joins the sample with origin `inspector`; there is no separate "add a unit" command.
- A plan with the method `acceptance_table` reads one row for the whole request and spreads its sample size across the lots in proportion, at least 1 each, so no lot is left out (S2).
- Growth after a failed unit is derived, not stored; a manual plan only raises its target. A follow-up round never grows.
- `inspect_more`: `furtherUnits` counts for the whole request, from one pool of units with no result in any round, and is stored as `disposition.further_units`. `further_units_too_many` is an addition to S5. There is no cap on rounds (Q4).
- The decide command accepts `inspect_more` through a schema of its own (`inspectMoreDecisionSchema`), not by widening `decideDispositionSchema`, so no existing code sees the new action and nothing can decide it before its guards are merged.
- A request that follows an `inspect_more` request can be decided only after its own inspection is finished; before that every decision is refused (`request_not_ready`). This closes the way round S6 that Q12 of 21 Dec would otherwise leave. A public create that names a source line and `previousRequestId` is refused, because the narrowed key would let it share a receipt line.
- The second person (QS24) is the tech lead's reading of decision 8 and S5: the person who sends the command holds `quality.inspection.approve` and is `created_by` of no result line, void, unit result or lot result of any round. It is the v1 rule of owner answer Q2 until the approvals module (W1) exists. QS23 refuses a failed lot outright until QS24 lands.
- A follow-up's Start copies the earlier round's standard and stored parameter text byte for byte, refuses a different `standardCode`, and applies no tenant limits or flagged units. A follow-up of an inspection with no plan is read as a manual plan with a count to reach (`furtherUnits`).
- Rounds are walked one statement per round through `previous_request_id`: no raw SQL and no recursive query are allowed, and depth equals the number of human decisions.
- The first-pass figure needs no change: `countFirstPass` counts a first decision that is not `release` as decided and not passed and leaves out requests that name a previous one. QS23 pins it with a test.
- The pieces basis needs a lot unit of dimension `count` and a whole quantity, and is refused at Start otherwise. "Pieces only with manual selection" is an inference, as is "a plan on pieces asks for further units".
- Flagged units: `finding.packageCode` equals the stock key's `handlingUnitCode` (receiving writes the declared package code as the unit code). The plan counts from the units that are not flagged.
- The tenant's numbers are one `decimals` setting for each standard, tenant level only, versioned together; the switch of S3 is stored as "1" or "0". `at` is the instant of the command, as the point limits' port reads it.
- Photos are given when the defect is recorded and attached to `{quality, defect_record, lineId}`; `photoFileIds` on the command is optional (rule 11). The limit of 5 is the record's product-wide Q7 value, held in `core/contracts`. A batch read, `listAttachmentsOfRecords`, is a separate `platform/files` task (QS9).
- The kit already has `PhotoCapture`; the photo control copies `core/gate/ui/visit-photos.tsx`. The preview on the standards page shows counts, not unit names, which would need a seed.
- The demo roles list their keys, so QS29 adds a `quality-lead` role that holds `quality.inspection.approve` and the sampling-plan permissions.

**Conflicts between the brief, the plan and the code**
- `quality.inspection.approve` is named by the ADR but not defined in code; QS24 adds it. No second-person check exists in any core handler and `CommandSession` does not expose permissions, so the controller passes `mayApprove` into the factory.
- `limitsByCodeSchema` allows only decimal strings, so the switch of S3 cannot be one of its keys; QS2 gives the contract a typed shape and QS28 stores the one setting value as decimals.
- `design/quality-design.md` §4.3 and §4.4 differ from the ADR (plans per tenant, `voided_at`, photo references on the defect). I followed the ADR.
- The ADR names one new table and the pieces "on an inspection unit"; this draft uses one event table and a column.

**Parts of S1 to S8 not turned into a task, and why**
- "Hold lot" on a failed unit (drawn on INS-Standards) is not in S5. Not built.
- The apparel pack's plan (Q9): no task, by the brief's rule 8 and Q9. Its removal reasons and plan are one later pack task, after the client confirms the figures. Test fixtures carry their own plan.
- MOB-Receive "sampling" and the worklist's "Trims AQL" tab (W19 "Covers"): S2 picks at inspection Start, not at receipt, so the handheld receiving screen needs a decision of its own; a trims standard needs the client's tests (W11) and a pack standard (Q9).
- Photo capture on the handheld (Q8 says it follows). A photo of a unit with no defect (S8 leaves it out). Cancelling a follow-up request (no cancel command exists; the stock stays held).
- Standards edited as a whole, a cap on rounds and the concession: left out by the amendment.
- Other kinds of finding that join the sample under S3: only package-weight findings exist.
