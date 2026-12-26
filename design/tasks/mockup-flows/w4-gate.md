# W4: A vehicle held or turned away at the gate, dock doors and booked slots

Tasks for ADR-0025, amendment of 25 Dec 2026 (G1 to G6), accepted 26 Dec 2026. They replace the outline of W4 in [waiting.md](waiting.md). Each task is opened as one issue, with the task id in its title; the issue is the plan. The rules for every task are in [the mockup flows plan](../../mockup-flows-plan.md).

## Table of tasks

| Id | Title | Module | Tag | Depends on | Review | Size |
| -- | ----- | ------ | --- | ---------- | ------ | ---- |
| GS1 | Contract: the gate stop, its commands and reads, and its fields on the purchasing reads | core/contracts | Phase 1 | none | RBP reads before merge | ~330 |
| GS2 | Gate pack topic `stop-reasons` | core/gate | Phase 1 | GS1 | Usual review | ~100 |
| GS3 | The pack check learns the gate topic | tools | Phase 1 | GS2 | Usual review | ~40 |
| GS4 | Host: the edition reads the gate topic | products/loomtiq/apps/api | Phase 1 | GS2 | Usual review | ~30 |
| GS5 | Pack data: stop reasons of apparel and paints | packs | Phase 1 | GS2, GS3, GS4 | Usual review | ~70 |
| GS6 | Schema, turn 1: the stop, its receipts and photos, and the stop of a visit | core/gate | Phase 1 | GS1 | RBP reads before merge | ~270 |
| GS7 | Hold a vehicle, and the three stop keys | core/gate | Phase 1 | GS1, GS2, GS6 | RBP reads before merge | ~380 |
| GS8 | Turn a vehicle away at once | core/gate | Phase 1 | GS7 | Usual review | ~300 |
| GS9 | Turn a held vehicle away | core/gate | Phase 1 | GS8 | Usual review | ~250 |
| GS10 | Gate-in names its stop: let a held vehicle in | core/gate | Phase 1 | GS7 | RBP reads before merge | ~380 |
| GS11 | A plain gate-in is refused for a held receipt | core/gate | Phase 1 | GS10 | Usual review | ~220 |
| GS12 | Read the stops and the stop reasons | core/gate | Phase 1 | GS7 | Usual review | ~330 |
| GS13 | The visit reads show the stop they came from | core/gate | Phase 1 | GS10, GS12 | Usual review | ~220 |
| GS14 | Gate answers purchasing: the newest stop and the stop a visit came from | core/gate | Phase 1 | GS10 | Usual review | ~220 |
| GS15 | Gate answers purchasing: every visit of an expected receipt | core/gate | Phase 1 | none | RBP reads before merge | ~170 |
| GS16 | Purchasing reads the stop: board row and waiting status | core/purchasing | Phase 1 | GS1 | Usual review | ~300 |
| GS17 | Host: wire the stop reasons and the gate functions for purchasing | products/loomtiq/apps/api | Phase 1 | GS5, GS12, GS14, GS15, GS16 | Usual review | ~170 |
| GS18 | Gate screen port: the stop calls | core/gate (`ui/`) | Phase 1 | GS1 | Usual review | ~250 |
| GS19 | Gate screen: hold or reject a vehicle, and the held list | core/gate (`ui/`) | Phase 1 | GS18 | Usual review | ~390 |
| GS20 | Gate screen: let a held vehicle in, and the newest stop beside a receipt | core/gate (`ui/`) | Phase 1 | GS19 | Usual review | ~300 |
| GS21 | Web gate page: the stop reasons, the held list, the keys | products/loomtiq/apps/web | Phase 1 | GS17, GS20 | Usual review | ~240 |
| GS22 | Receiving screen: the time held beside the waiting charge | core/purchasing (`ui/`) | Phase 1 | GS1 | Usual review | ~220 |
| GS23 | Inbound board: the newest stop of an expected receipt | core/purchasing (`ui/`) | Phase 1 | GS1 | Usual review | ~190 |
| GS24 | Contract: the dock door and the door of a visit | core/contracts | Phase 1 | GS1 | RBP reads before merge | ~200 |
| GS25 | Schema, turn 2: the dock door and the door of a visit | core/gate | Phase 1 | GS6, GS24 | RBP reads before merge | ~360 |
| GS26 | Door master: save, inactivate, and the door keys | core/gate | Phase 1 | GS24, GS25 | RBP reads before merge | ~300 |
| GS27 | Door master: read the doors | core/gate | Phase 1 | GS26 | Usual review | ~200 |
| GS28 | Give or change the door of a vehicle on site | core/gate | Phase 1 | GS26 | Usual review | ~340 |
| GS29 | Gate-in gives a door, gate-out frees it, the visit reads show it | core/gate | Phase 1 | GS10, GS28 | Usual review | ~350 |
| GS30 | Demo roles for stops and doors, and the demo doors | products/loomtiq/apps/api | Phase 1 | GS7, GS26 | RBP reads before merge | ~190 |
| GS31 | Gate screen port: the door calls | core/gate (`ui/`) | Phase 1 | GS24 | Usual review | ~220 |
| GS32 | Door master screen | core/gate (`ui/`) | Phase 1 | GS31 | Usual review | ~380 |
| GS33 | Gate screen: the door of each vehicle, "waiting for a door", assign | core/gate (`ui/`) | Phase 1 | GS20, GS31 | Usual review | ~360 |
| GS34 | Web: the doors page, the door menu, the gate page's doors | products/loomtiq/apps/web | Phase 1 | GS21, GS30, GS32, GS33 | RBP reads before merge | ~250 |
| GS35 | Contract: the dock slot and the dock schedule | core/contracts | Phase 1 | GS24 | RBP reads before merge | ~210 |
| GS36 | Schema, turn 3: the dock slot and its receipts | core/gate | Phase 1 | GS25, GS35 | RBP reads before merge | ~230 |
| GS37 | Book a slot, and the slot keys | core/gate | Phase 1 | GS36 | RBP reads before merge | ~370 |
| GS38 | Change and cancel a slot, read one slot, and a door in use by a slot | core/gate | Phase 1 | GS37 | Usual review | ~390 |
| GS39 | Gate-in closes the slots of the receipts it brings | core/gate | Phase 1 | GS29, GS38 | Usual review | ~230 |
| GS40 | The dock schedule read, with "late" | core/gate | Phase 1 | GS39 | Usual review | ~340 |
| GS41 | Host: the branch clock for the schedule, and the slot keys of the demo roles | products/loomtiq/apps/api | Phase 1 | GS30, GS40 | RBP reads before merge | ~120 |
| GS42 | Gate screen port: the slot and schedule calls | core/gate (`ui/`) | Phase 1 | GS35 | Usual review | ~200 |
| GS43 | Dock schedule screen | core/gate (`ui/`) | Phase 1 | GS42 | Usual review | ~390 |
| GS44 | Slot booking form | core/gate (`ui/`) | Phase 1 | GS43 | Usual review | ~380 |
| GS45 | Web: the dock schedule on the inbound page | products/loomtiq/apps/web | Phase 1 | GS41, GS44 | Usual review | ~250 |
| GS46 | Handheld gate: Hold and Reject | products/loomtiq/apps/mobile | Mockup | GS8, GS12, GS17, FA13 | Usual review | ~370 |
| GS47 | Handheld gate: held vehicles, and let one in | products/loomtiq/apps/mobile | Mockup | GS12, GS46, FA12 | Usual review | ~330 |

Build order: GS1 to GS23 and GS24 to GS34 (G1 to G5) first, then GS35 to GS45 (G6, the booked slots and the dock schedule), as the record asks. The handheld (GS46, GS47) follows the web (Q7). No Phase 1 task depends on a Mockup task. No task in this list posts stock or moves money, so none needs the independent review.

Schema turns in `core/gate/infra/migrations` (the last one today is `0007_policy_id_list_subselect`). Each turn takes two numbers: the generated migration, then the row-level security migration (the pattern of `0004` and `0005`):

| Turn | Task | Migration | Row-level security migration |
| ---- | ---- | --------- | ---------------------------- |
| 1 | GS6 | `0008_gate_stop` | `0009_gate_stop_row_level_security` |
| 2 | GS25 | `0010_dock_door_and_visit_door` | `0011_dock_door_and_visit_door_row_level_security` |
| 3 | GS36 | `0012_dock_slot` | `0013_dock_slot_row_level_security` |

Contract tasks (GS1, GS24, GS35) all change `core/contracts/src/index.ts`, a file every contract task edits: merge them one at a time, in the order of their numbers.

## GS1: Contract: the gate stop, its commands and reads, and its fields on the purchasing reads

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G2, G3, G4, Q2 to Q4).

**RBP reads before merge.** It is a contract, and it adds optional fields to gate-in.

**Why.** A vehicle that is not let in has no record today. G1 gives it one: a stop. The commands, the reads, the refusals and the two fields purchasing shows (the board's newest stop, the waiting status's held time) are written once, so that gate, purchasing, the screens and the handheld build against the same words.

**Goal:** The contract of the gate stop, the optional fields that let gate-in name a stop, and the stop fields of the purchasing board row and waiting status.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/gate-stop.ts` (new), `core/contracts/src/gate-stop-commands.ts` (new), `core/contracts/src/gate-visit.ts`, `core/contracts/src/gate-visit-commands.ts`, `core/contracts/src/purchasing-read.ts`, `core/contracts/src/purchasing-waiting.ts`, `core/contracts/src/index.ts`, `core/contracts/tests/gate-stop.spec.ts` (new), `core/contracts/tests/gate-visit.spec.ts`, `core/contracts/tests/purchasing-waiting.spec.ts`, `core/contracts/tests/purchasing.spec.ts`.
**Copy this:** `core/contracts/src/gate-visit.ts` (limits, `shortText`, read schemas, paths), `core/contracts/src/gate-visit-commands.ts` (envelope, results, error table) and the reason code of `reprintLabelsCommandSchema` in `core/contracts/src/labelling.ts` (pattern and message).

What the files hold:
- `gate-stop.ts`: `gateStopLimits` (receipts per stop 10, photos per stop 10, `noteLength` 500, `reasonCodeLength` 40); `gateStopStatuses` = `held`, `let_in`, `turned_away`; `gateStopReasonCode`, the pattern `^[a-z0-9_]{1,40}$` with the message of the reprint reason code; `gateStopSchema` (id, status, vehicleRef, driverName, `expectedReceipts` 0 to 10 of `{ id, number }` where `number` is nullable, `reasonCode`, `note` nullable, `photoFileIds`, `stoppedBy`, `stoppedAt`, `decision` nullable with `decidedBy`, `decidedAt`, `reasonCode` nullable, `note` nullable, and `heldSeconds` (an integer, at least 0) with `asOf`); `gateStopReasonSchema` (`code`, `label`, `noteRequired`); `gateStopsQuerySchema` (`pageSize`, `pageToken`, `status` defaulting to `held`); `gateStopsSchema` (rows, `nextPageToken`, `total`); `gateStopReadPaths` (`/v1/gate/stops`, `/v1/gate/stops/{gateStopId}`, `/v1/gate/stop-reasons`).
- `gate-stop-commands.ts`: `holdVehicleSchema` (envelope, `vehicleRef`, `driverName`, `expectedReceiptIds` 0 to 10 without repeats, `reasonCode`, `note` optional, `photoFileIds` 0 to 10); `turnVehicleAwaySchema` (the same fields: a stop created as turned away); `turnHeldVehicleAwaySchema` (envelope, `gateStopId`, `reasonCode`, `note` optional); `gateStopResultSchema` (`commandId`, `gateStopId`, `status`, `stoppedAt`, `decidedAt` nullable); `gateStopErrors`: `expected_receipt_held`, `gate_stop_not_found`, `gate_stop_not_held`, `stop_reason_unknown`, `stop_note_required`, `gate_stop_edit_required`, each with a message.
- `gate-visit-commands.ts`: `recordGateInSchema` gains `gateStopId` and `letInNote`, both `.optional()` (not a default), so that a retry sent before this change keeps its fingerprint (rule 11: the fingerprint is taken over the parsed input).
- `gate-visit.ts`: `gateVisitSchema` gains `stop`, `{ id, reasonCode, stoppedAt, heldSeconds }`, as `.nullable().default(null)`; `heldSeconds` is whole seconds, the visit's gate-in minus `stoppedAt`.
- `purchasing-waiting.ts`: `heldStopSchema` = `{ gateStopId, reasonCode, reasonLabel` nullable`, stoppedAt, heldSeconds }`; `waitingStatusSchema` gains `heldStop: heldStopSchema.nullable().default(null)`.
- `purchasing-read.ts`: `gateStopSummarySchema` = `{ gateStopId, status, reasonCode, reasonLabel` nullable`, stoppedAt, decidedAt` nullable`}`; `inboundBoardRowSchema` gains `gateStop: gateStopSummarySchema.nullable().default(null)`.

**Acceptance tests (unit)**
- TC1 Given a hold with no expected receipt, one with ten and one with eleven, when each is parsed, then the first two parse and the third fails on `expectedReceiptIds`.
- TC2 Given a hold with a repeated expected receipt, a note of 501 characters, or eleven photos, when each is parsed, then each fails on its own field.
- TC3 Given the reason codes `papers_missing`, `Papers`, `papers missing`, an empty one and one of 41 characters, when each is parsed, then only the first passes.
- TC4 Given an old gate-in body with neither `gateStopId` nor `letInNote`, when it is parsed, then the object has neither key, so its payload fingerprint is the one it had before.
- TC5 Given a gate-in body with `gateStopId` and a `letInNote`, when it is parsed, then both are kept; a `letInNote` of 501 characters fails.
- TC6 Given a stop read of status `held` with no decision, when it is parsed, then it parses; a `turned_away` stop with `decision` null fails; a negative `heldSeconds` fails.
- TC7 Given the stops query with no `status`, when it is parsed, then it is `held`; an unknown status fails.
- TC8 Given a visit read without `stop`, when it is parsed, then `stop` is null; a stop without `heldSeconds` fails.
- TC9 Given a waiting status without `heldStop`, when it is parsed, then `heldStop` is null; with one, `reasonCode`, `stoppedAt` and `heldSeconds` are required and `reasonLabel` may be null.
- TC10 Given a board row without `gateStop`, when it is parsed, then `gateStop` is null; a `let_in` summary with `decidedAt` null fails and an unknown status fails.

**Out of scope:** the door and slot contracts; any code in gate or purchasing.
**Depends on:** none.
**Size:** about 330 lines.
**Recorded defaults:**
- Three commands, not one: holding needs `gate.stop.save`, turning away needs `gate.stop.edit` (G3), and a command has one key. Letting in is the gate-in command (G1).
- A stop for a vehicle with no expected receipt is a stop with an empty list; the gate-in that lets it in names receipts of its own (Q3).
- For a stop created as turned away, `reasonCode` is the reason of the stop and of the decision. For a held stop turned away, the stop keeps its hold reason and the decision carries its own `reasonCode`.
- `heldSeconds` is computed by the server: for a held stop, now minus `stoppedAt`; for a decided stop, `decidedAt` minus `stoppedAt`; on a visit, gate-in minus `stoppedAt` (let-in and gate-in are one transaction). A screen never counts it (7 Dec, D8).
- The board summary carries one stop, the newest, and only while no newer visit exists (G4). `reasonLabel` is nullable because the words come from the host.
- The command paths live in the screens' HTTP client, as `gateCommandPaths` does today.

## GS2: Gate pack topic `stop-reasons`

Part of ADR-0025, amendment of 25 Dec 2026 (G3, Q5).

**Usual review.**

**Why.** The reason a vehicle is held or turned away is pack data (G3, rule 8). Core ships no codes. Gate needs a topic of its own, so that the pack check and the host can read a gate file.

**Goal:** `core/gate` declares the pack topic `stop-reasons` and exports its schema.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first: `gateStopReasonCode` in `core/contracts/src/gate-stop.ts`.
**Generator:** none.
**Files:** `core/gate/pack/stop-reasons-topic.ts` (new), `core/gate/tests/stop-reasons-topic.spec.ts` (new), `core/gate/index.ts`, `core/gate/README.md`, `core/gate/AGENTS.md`.
**Copy this:** `core/labelling/pack/label-reprint-reasons-topic.ts`.

What it holds:
- `gateStopReasonsPackSchema`: `{ reasons: [{ code, messageKey, noteRequired }] }`, at least one reason, no code twice, `code` is `gateStopReasonCode`, `messageKey` a dotted key, `noteRequired` a boolean that defaults to false.
- `gatePackTopics = { 'stop-reasons': gateStopReasonsPackSchema }` and the type `GateStopReasonEntry`, exported from `index.ts`.
- README: the glossary gains "Stop reason" and the troubleshooting table gains "Pack check says module gate has no topic".

**Acceptance tests (unit)**
- TC1 Given a file with three reasons, when it is parsed, then it parses and `noteRequired` is false where it is left out.
- TC2 Given a file with no reason, when it is parsed, then it fails with "at least one reason".
- TC3 Given a code listed twice, when it is parsed, then it fails naming the code and its position.
- TC4 Given a code with a capital letter or a space, when it is parsed, then it fails.
- TC5 Given `gatePackTopics`, when its keys are read, then the only key is `stop-reasons`.

**Out of scope:** the pack data; reading the file; the pack check.
**Depends on:** GS1.
**Size:** about 100 lines.
**Recorded defaults:**
- The "note required when the code is `other`" rule of G3 is a flag on the reason (`noteRequired`), not the literal code `other` in core (rule 8). Apparel sets it on `other`.
- One topic serves hold and turn away: the record gives one set of codes (Q5).

## GS3: The pack check learns the gate topic

Part of ADR-0025, amendment of 25 Dec 2026 (G3).

**Usual review.**

**Why.** `tools/packs/check-packs.mjs` reads each module's topics from its `index.ts`. Until it lists gate, a file under `packs/<pack>/gate/` fails with "module gate does not declare pack topics".

**Goal:** The pack check accepts files under a pack's `gate/` folder and validates them against `gatePackTopics`.
**Module:** tools (`tools/packs`). **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `tools/packs/check-packs.mjs`, `tools/packs/check-packs.test.mjs`.
**Copy this:** the `labelling` entry of `moduleEntries` in `tools/packs/check-packs.mjs`, and its test in `tools/packs/check-packs.test.mjs`.

**Acceptance tests (unit)**
- TC1 Given a temporary pack with `gate/stop-reasons.json` that follows the topic, when the check runs, then it passes.
- TC2 Given the same file with a code twice, when the check runs, then it fails and names the file and the code.
- TC3 Given a file `gate/unknown-topic.json`, when the check runs, then it fails with "module gate has no topic unknown-topic".
- TC4 Given a reason whose `messageKey` is missing from the pack's `i18n/en.json`, when the check runs, then it fails naming the key.
- TC5 Given the repository's real packs, when the check runs, then it still passes.

**Out of scope:** the pack data; the host's own list of topics.
**Depends on:** GS2.
**Size:** about 40 lines.
**Recorded defaults:** the entry is `gate: { entry: 'core/gate/index.ts', topicsExport: 'gatePackTopics' }`, in the same alphabetical place as the others. `messageKeyFields` already contains `messageKey`.

## GS4: Host: the edition reads the gate topic

Part of ADR-0025, amendment of 25 Dec 2026 (G3).

**Usual review.**

**Why.** The host checks every topic file of the edition's packs against a list of the core modules' topics (`edition-topics.ts`). A file under `packs/<pack>/gate/` that the list does not know stops the host at start. The pack data must not land before the host knows the topic.

**Goal:** The host's list of pack topics has `gate`.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/modules/edition-topics.ts`, `products/loomtiq/apps/api/src/modules/edition.spec.ts`.
**Copy this:** the `labelling` entry of `topicsByModule` in `products/loomtiq/apps/api/src/modules/edition-topics.ts`, and its use in `products/loomtiq/apps/api/src/modules/edition.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a temporary pack with `gate/stop-reasons.json` that follows the topic, when the edition is checked, then no problem is reported.
- TC2 Given the same file with a code twice, when the edition is checked, then a problem names the file.
- TC3 Given a file `gate/unknown-topic.json`, when the edition is checked, then it reports "module gate has no topic unknown-topic".
- TC4 Given the repository's real packs, when the edition loads, then it loads as before.

**Out of scope:** reading the reasons for gate; the pack data.
**Depends on:** GS2.
**Size:** about 30 lines.
**Recorded defaults:** the entry is `gate: gatePackTopics`, in the alphabetical place among the others.

## GS5: Pack data: stop reasons of apparel and paints

Part of ADR-0025, amendment of 25 Dec 2026 (G3, Q5).

**Usual review.**

**Why.** Core ships no stop reason, so a hold cannot be recorded until a pack lists them. Q5 gives apparel its first five.

**Goal:** The apparel and paints packs list the reasons a vehicle may be held or turned away, with their words.
**Module:** packs (`packs/industry/apparel`, `packs/industry/paints`). **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `packs/industry/apparel/gate/stop-reasons.json` (new), `packs/industry/paints/gate/stop-reasons.json` (new), `packs/industry/apparel/i18n/en.json`, `packs/industry/paints/i18n/en.json`, `packs/industry/apparel/pack.json`, `packs/industry/paints/pack.json`, both `CHANGELOG.md`.
**Copy this:** `packs/industry/apparel/labelling/label-reprint-reasons.json` and its keys in `packs/industry/apparel/i18n/en.json`.

The codes (Q5): `papers_missing`, `seal_broken`, `not_expected`, `outside_hours`, `other` (with `noteRequired` true). Message keys `pack.apparel.gate.stopReason.<code>` and `pack.paints.gate.stopReason.<code>`; English words: "Papers missing", "Seal broken", "Not expected", "Outside receiving hours", "Other". Each pack version goes up by one minor and the change log says why.

**Acceptance tests**
- TC1 Given the apparel pack, when `node tools/packs/check-packs.mjs` runs, then it passes.
- TC2 Given the paints pack, when the check runs, then it passes.
- TC3 Given each pack's `en.json`, when the reasons are read, then every message key has English text.
- TC4 Given the apparel file, when it is read, then `other` has `noteRequired` true and the other four do not.
- TC5 Given both files, when their codes are compared, then they list the same codes in the same order.

**Out of scope:** reasons of other editions; core code; country packs.
**Depends on:** GS2, GS3, GS4.
**Size:** about 70 lines.
**Recorded defaults:** paints gets the same five codes. The record names apparel only (Q5), but a hold is about the vehicle and not about paint, and without a file the paints edition could not hold a vehicle (every code is refused when the pack lists none). The two projects are edited together because the two files must hold the same codes (TC5).

## GS6: Schema, turn 1: the stop, its receipts and photos, and the stop of a visit

Part of ADR-0025, amendment of 25 Dec 2026 (G1).

**RBP reads before merge.** It is a schema change.

**Why.** G1 asks for a record of its own for a vehicle that is not let in, one open stop for an expected receipt enforced by the database, and a visit that knows the stop it came from.

**Goal:** The gate schema has the stop, its expected receipts and its photos, with row-level security and the one-open-stop index, and the visit row can name its stop.
**Module:** core/gate. **Schema journal:** turn 1: `0008_gate_stop` and `0009_gate_stop_row_level_security`, after `0007_policy_id_list_subselect`.
**Contract:** merged first: `gateStopStatuses` in `core/contracts/src/gate-stop.ts`.
**Generator:** `migration`: `drizzle-kit generate` with `core/gate/infra/drizzle.config.ts` for `0008`; `drizzle-kit generate --custom` for `0009`, whose statements are the output of `rowLevelSecuritySql({ schema: 'gate', table, ownership: 'branch' })` in the form of `0007_policy_id_list_subselect.sql` (the list of branches in a subselect), not the older form of `0005`.
**Files:** `core/gate/infra/schema.ts`, `core/gate/infra/migrations/0008_gate_stop.sql`, `0009_gate_stop_row_level_security.sql`, `meta/_journal.json`, `meta/0008_snapshot.json`, `meta/0009_snapshot.json`, `core/gate/infra/gate-stop-repository.ts` (new: `insertGateStop`, `findStopById`, `findOpenStopLinks`), `core/gate/tests/integration/gate-tables.integration.spec.ts`, `core/gate/tests/integration/gate-stop-tables.integration.spec.ts` (new), `core/gate/tests/integration/gate-fixture.ts`.
**Copy this:** `gateVisitExpectedReceipt`, `gateVisitCheck` and `gateVisitPhoto` in `core/gate/infra/schema.ts`; `core/gate/infra/migrations/0005_visit_checks_photos_row_level_security.sql` with the policy form of `0007`.

Tables (each has `id`, `standardColumns()`, `branchScopeColumns()`):
- `gate_stop`: `vehicle_ref`, `driver_name`, `status` (check: `held`, `let_in`, `turned_away`), `reason_code`, `note` nullable, `stopped_by_id`, `stopped_by_name`, `stopped_at`, `decided_by_id`, `decided_by_name`, `decided_at`, `decision_reason_code`, `decision_note` (all nullable). Checks: a `held` stop has no decision columns; a decided stop has `decided_by_id`, `decided_at` and `decided_at >= stopped_at`; a `turned_away` stop has `decision_reason_code`. Unique `(tenant_id, branch_id, id)` for the foreign keys.
- `gate_stop_expected_receipt`: `gate_stop_id`, `expected_receipt_id` (a checked id), `open` boolean default true. Unique `(tenant_id, gate_stop_id, expected_receipt_id)`. Partial unique index `gate_stop_expected_receipt_open_uidx` on `(tenant_id, expected_receipt_id)` where `open`: one open stop for an expected receipt. A plain index on `(tenant_id, expected_receipt_id)` for the newest-stop read. Composite foreign key to the stop, `restrict`.
- `gate_stop_photo`: `gate_stop_id`, `attachment_id` (a checked id of `platform/files`). Unique per stop and attachment. Foreign key as above.
- `gate_visit` gains `gate_stop_id` uuid nullable, with a composite foreign key `(tenant_id, branch_id, gate_stop_id)` to the stop, `restrict`, and a partial unique index `gate_visit_gate_stop_uidx` on `(tenant_id, gate_stop_id)` where `gate_stop_id is not null`: one stop becomes one visit. The visit row is written at insert only, so D3 of 7 Dec stands.
- The index names are exported from `schema.ts` as `OPEN_STOP_FOR_RECEIPT_INDEX` and `VISIT_OF_STOP_INDEX`, beside `EXPECTED_RECEIPT_ON_SITE_INDEX`, for the commands that map a violation.

**Acceptance tests (integration)**
- TC1 Given a held stop with one receipt, when a second held stop for the same receipt is inserted, then the database refuses it on `gate_stop_expected_receipt_open_uidx`.
- TC2 Given a stop whose link has `open` false, when a new stop for that receipt is inserted, then it is accepted.
- TC3 Given a `held` row with a decision column set, or a `turned_away` row with no `decision_reason_code`, when it is inserted, then the database refuses it on its check.
- TC4 Given each of the three new tables, when the two-tenant isolation suite runs (`defineTenantIsolation`, ownership `branch`), then each passes, and `gate_visit` still passes.
- TC5 Given a visit that names a stop of another branch, when it is inserted, then the composite foreign key refuses it.
- TC6 Given two visits that name the same stop, when the second is inserted, then the database refuses it on `gate_visit_gate_stop_uidx`.
- TC7 Given a visit with no stop, when it is inserted, then `gate_stop_id` is null and every existing gate test still passes.
- TC8 Given the two new migrations, when `pnpm db:migrate:check` and `pnpm db:rls:check` run, then both pass.

**Out of scope:** any command or read; the door and slot tables.
**Depends on:** GS1.
**Size:** about 270 lines, most of them the two migration files and the snapshot.
**Recorded defaults:**
- The stop's expected receipts are rows of their own with an `open` flag that is cleared when the stop is decided, as `on_site` is cleared at gate-out. The flag carries the index.
- The decision of a stop is set in columns of the stop row. The stop changes once (G1), and the update is guarded by `status = 'held'`.
- No foreign key to another module: expected receipt ids and attachment ids are checked ids (ADR-0016).

## GS7: Hold a vehicle, and the three stop keys

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, Q4).

**RBP reads before merge.** It adds permission keys.

**Why.** The guard needs to hold a vehicle with a reason, a note and photos, for zero to ten expected receipts, without letting it in.

**Goal:** The command `hold_vehicle` records a held stop, under the new key `gate.stop.save`; the keys `gate.stop.view` and `gate.stop.edit` are registered here too.
**Module:** core/gate. **Schema journal:** none (uses turn 1).
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` and `gate-stop-commands.ts` (`holdVehicleSchema`, `gateStopResultSchema`, `gateStopErrors`).
**Generator:** `command` for `hold_vehicle`.
**Files:** `core/gate/domain/permissions.ts` (`gateStopView`, `gateStopSave`, `gateStopEdit`), `core/gate/application/hold-vehicle.ts` (new), `core/gate/application/stop-reasons.ts` (new: `assertKnownReason`), `core/gate/application/ports.ts`, `core/gate/api/gate.controller.ts` (route `POST /v1/gate/stops`), `core/gate/index.ts`, `core/gate/tests/permissions.spec.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/hold-vehicle.spec.ts` (new), `core/gate/tests/integration/hold-vehicle.integration.spec.ts` (new), `core/gate/README.md`, `core/gate/AGENTS.md`.
**Copy this:** `core/gate/application/gate-in.ts` (branch scope, checking each expected receipt through the port, photos through `attachToRecord`, the audit rows, mapping a unique violation) and `core/gate/domain/permissions.ts`.

What it does:
- Keys (group `transaction`, menu `stop`, module label "Gate"): `gate.stop.view` "View gate stops", `gate.stop.save` "Hold a vehicle", `gate.stop.edit` "Turn away or let in a held vehicle". Added to `permissions`.
- `GatePorts` gains two members, both optional: `stopReasons?: () => readonly GateStopReasonEntry[]` and `stopReasonLabels?: ReadonlyMap<string, string>`. A host that passes none lists no reason, so every code is refused with `stop_reason_unknown`.
- The command: at the principal's active branch; each expected receipt is checked as at gate-in (known, in the branch, `submitted`); a receipt that is on site is refused with `expected_receipt_on_site`; the reason code must be in the pack list (`stop_reason_unknown`), and a reason with `noteRequired` needs a non-empty note (`stop_note_required`); photos are attached with `attachToRecord` to record `gate` / `gate_stop` in the same transaction (the record is free-form, as `gate_visit` is; no registration is needed); the stop and its links are inserted `held`, open. A unique violation on the open-stop index is `expected_receipt_held`. The audit row lists vehicle, driver, reason, note, receipts and photos.

**Acceptance tests**
- TC1 (integration) Given a vehicle with two submitted receipts and the reason `papers_missing`, when the guard holds it, then one stop `held` with two open links exists, the instants are the server's, and the audit row lists the reason.
- TC2 (integration) Given a hold with no expected receipt, when it is sent, then it is recorded with no link.
- TC3 (integration) Given a receipt that already has an open stop, when it is held again with a new command id, then `expected_receipt_held` is returned and no row is written.
- TC4 (integration) Given a receipt that is on site, a draft or voided one, and an unknown one, when each is held, then the answers are `expected_receipt_on_site`, `expected_receipt_not_submitted` and `expected_receipt_not_found`.
- TC5 (integration) Given the reason `other` with `noteRequired` and no note, or a code not in the list, when the hold is sent, then the answers are `stop_note_required` and `stop_reason_unknown`.
- TC6 (integration) Given a photo that is not an available file of the caller, when the hold is sent, then WRITE-001 names `attachments` and nothing is written; given two good photos, both are attached to the stop.
- TC7 (integration) Given the same command id and body sent twice, when the second arrives, then there is one stop and the same result.
- TC8 (unit) Given a host that passes no `stopReasons`, when any code is sent, then `stop_reason_unknown` is returned.
- TC9 (unit) Given the permission list and the route table of `route-permissions.spec.ts`, when they are read, then the three keys are registered with the actions `view`, `save` and `edit` and `POST /v1/gate/stops` holds `gate.stop.save`.
- TC10 (unit) Given `supplierRoleKeys` of `@loomtiq/purchasing`, when it is read, then it holds none of the keys `gate.stop.*` (a supplier user never reaches the gate).

**Out of scope:** turning away; letting in; reads; the demo roles; the screen.
**Depends on:** GS1, GS2, GS6.
**Size:** about 380 lines with tests.
**Recorded defaults:**
- The vehicle reference and driver are required, as at gate-in. A vehicle that nobody expects is the plain case of zero receipts (G1).
- A hold and a plain gate-in of the same receipt can commit together (the two rows live in two tables, so no index ties them). The visit then stands and the stop stays `held` with an open link; after the vehicle leaves, a plain gate-in of that receipt is refused with `expected_receipt_held` until the person in charge turns the stale stop away. The README troubleshooting table says so.
- No notification is sent for a hold: alerts are a separate decision (G4).

## GS8: Turn a vehicle away at once

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, G4).

**Usual review.**

**Why.** The person in charge of the gate turns a vehicle away the moment it arrives. The expected receipt does not change (G4).

**Goal:** The command `turn_vehicle_away`, under `gate.stop.edit`, creates a stop already turned away.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop-commands.ts` (`turnVehicleAwaySchema`).
**Generator:** `command`.
**Files:** `core/gate/application/turn-vehicle-away.ts` (new), `core/gate/application/stop-checks.ts` (new: the receipt, reason and photo checks moved out of `hold-vehicle.ts`), `core/gate/application/hold-vehicle.ts`, `core/gate/api/gate.controller.ts` (route `POST /v1/gate/stops/turn-away`), `core/gate/index.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/turn-vehicle-away.spec.ts` (new), `core/gate/tests/integration/turn-vehicle-away.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/gate/application/gate-in.ts` (the receipt checks, the photos, the mapping of a unique violation).

What it does:
- The same checks as a hold (receipts known, submitted, not on site; reason; note rule; photos), then a pre-read of the open links of the named receipts: a receipt that has an open stop is refused with `expected_receipt_held` (the open-stop index cannot fire, because the new links are inserted not open).
- The stop is inserted `turned_away` with `decided_by`, `decided_at` and `decision_reason_code` equal to its own, and its links with `open` false, so a receipt turned away never blocks a later stop or gate-in.
- The route holds `gate.stop.edit`. The audit row lists the stop and the decision.

**Acceptance tests**
- TC1 (integration) Given a vehicle nobody expects, when it is turned away at once with `not_expected`, then a stop `turned_away` exists with no link and the decision equals the stop's own.
- TC2 (integration) Given a vehicle with a receipt turned away at once, when the same receipt is held afterwards, then the hold is accepted (the link is not open).
- TC3 (integration) Given a receipt that has a held stop, when a vehicle with that receipt is turned away at once, then `expected_receipt_held` is returned and nothing is written.
- TC4 (integration) Given the reason `other` and no note, when the command is sent, then `stop_note_required` is returned.
- TC5 (integration) Given the expected receipt of a turned-away vehicle, when the lookup port is read afterwards, then it is still `submitted`, gate wrote nothing to it, and it can be named by a new hold or a gate-in.
- TC6 (unit) Given a principal with `gate.stop.save` only, when the route is called, then it is refused.
- TC7 (integration) Given the same command id and body sent twice, when the second arrives, then there is one stop.

**Out of scope:** turning a held stop away; voiding a wrong stop (Q8: not in this version); telling the supplier (G4: alerts are separate).
**Depends on:** GS7.
**Size:** about 300 lines with tests.
**Recorded defaults:** turning away needs a second person in no case (Q1): the key and the audit row are the control. The race with a plain gate-in is the one written for the hold.

## GS9: Turn a held vehicle away

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, G4).

**Usual review.**

**Why.** A held vehicle may be turned away by the person in charge, with a reason.

**Goal:** The command `turn_held_vehicle_away`, under `gate.stop.edit`, decides a held stop.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop-commands.ts` (`turnHeldVehicleAwaySchema`).
**Generator:** `command`.
**Files:** `core/gate/application/turn-held-vehicle-away.ts` (new), `core/gate/infra/gate-stop-repository.ts` (`decideStop`), `core/gate/api/gate.controller.ts` (route `POST /v1/gate/stops/:id/turn-away`), `core/gate/index.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/integration/turn-held-vehicle-away.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/gate/application/gate-out.ts` (an update guarded by state, a refusal that says why, and `assertSameVisit` in `gate.controller.ts` for the id in the address).

What it does:
- One update `where id = :id and branch = :branch and status = 'held'` that sets the decision, `status = 'turned_away'` and `version + 1`; the stop's links get `open` false in the same transaction. Zero rows: `gate_stop_not_found` for an unknown id or another branch, `gate_stop_not_held` when it was decided already. The reason is checked against the pack list and the note rule applies.
- The route refuses a body whose `gateStopId` differs from the address.

**Acceptance tests (integration)**
- TC1 Given a held stop, when it is turned away with `seal_broken`, then its status is `turned_away`, the decision has the person, the instant and the code, the links are not open, and the audit row shows `held` to `turned_away`.
- TC2 Given a stop already turned away or let in, when it is turned away again with a new command id, then `gate_stop_not_held` is returned.
- TC3 Given a stop of another branch or an unknown id, when it is turned away, then `gate_stop_not_found` is returned.
- TC4 Given two guards who turn the same held stop away at the same moment, when both commands run, then one succeeds and the other gets `gate_stop_not_held`.
- TC5 Given the reason `other` and no note, when the command is sent, then `stop_note_required` is returned.
- TC6 Given a body whose `gateStopId` differs from the address, when the route is called, then WRITE-001 names `gateStopId`.
- TC7 Given the receipts of a turned-away held stop, when a new hold names one of them, then it is accepted.

**Out of scope:** letting in; voiding a wrong stop (Q8).
**Depends on:** GS8.
**Size:** about 250 lines with tests.
**Recorded defaults:** a held stop turned away is a decision on the same row, never a new row.

## GS10: Gate-in names its stop: let a held vehicle in

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, Q3).

**RBP reads before merge.** It is a permission rule: letting in needs a second key inside a command. It does not change the instant the waiting charge counts from: the visit is created in the same moment as the let-in, so its gate-in is still the moment of entry (G2).

**Why.** Letting a held vehicle in is the gate-in command that names the stop.

**Goal:** Gate-in accepts `gateStopId` and `letInNote`, turns the stop `let_in` in the same transaction, creates the visit with the stop's id, and needs `gate.stop.edit` for it.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-visit-commands.ts` and `gate-stop-commands.ts` (`recordGateInSchema` with `gateStopId`, `letInNote`; `gate_stop_edit_required`).
**Generator:** none (a change to a command).
**Files:** `core/gate/application/gate-in.ts`, `core/gate/application/let-in-stop.ts` (new), `core/gate/infra/gate-stop-repository.ts` (`letInStop`), `core/gate/infra/gate-visit-repository.ts` (`gateStopId` on `NewGateVisit`), `core/gate/api/gate.controller.ts`, `core/gate/tests/gate-in.spec.ts`, `core/gate/tests/integration/gate-in-stop.integration.spec.ts` (new), `core/gate/tests/gate-in-controller.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/gate/application/gate-in.ts` itself, and `core/purchasing/application/goods-receipt-confirm.ts` with `core/purchasing/api/controller-support.ts` for a second key read from the principal's granted set.

What it does:
- `GateCommandOptions` gains `granted?: ReadonlySet<string>`, which the controller fills from `principal.permissions`. A gate-in that names a stop needs `gate.stop.edit` in it; without the key (or with no `granted`) it is refused with `gate_stop_edit_required`, a refusal with words (`GateRefusal`), not a bare `AuthError`.
- With `gateStopId`: the stop is let in by `update … where status = 'held' and branch = :branch` (so a racing turn away or a second let-in loses); zero rows are `gate_stop_not_held` or `gate_stop_not_found`. The links of the stop get `open` false. The visit row is inserted with `gate_stop_id` (a unique violation on `VISIT_OF_STOP_INDEX` is `gate_stop_not_held`). The decision note is `letInNote`. All in the gate-in's transaction: a refusal later in it leaves the stop held.
- The gate-in's receipts need not be those of the stop (Q3): the papers may have been corrected. A stop with no receipt is let in by a gate-in that names receipts of its own.
- The `vehicleArrived` notice is sent as today.
- Replay: the platform's replay check returns the stored result before `handle` runs, so a second send of a successful let-in with the same command id is not checked again for `gate.stop.edit`. The README says so.

**Acceptance tests**
- TC1 (integration) Given a held stop for receipt A, when gate-in names the stop with receipt A and the principal holds `gate.stop.edit`, then the stop is `let_in` with the guard's name and the same instant as the visit's gate-in, the visit has `gate_stop_id`, and receipt A is on site.
- TC2 (integration) Given a held stop for receipt A, when gate-in names the stop with receipts A and B, then it succeeds (Q3).
- TC3 (integration) Given a held stop with no receipt, when gate-in names the stop with receipt C, then it succeeds and receipt C is on site.
- TC4 (integration) Given a gate-in naming a stop without `gate.stop.edit`, when it is sent, then `gate_stop_edit_required` is returned and the stop is still held.
- TC5 (controller, `gate-in-controller.spec.ts`) Given a principal with `gate.visit.save` only, when the gate-in route is called with a `gateStopId`, then it is refused; given one with both keys, the controller passes `granted` and it succeeds.
- TC6 (integration) Given a stop already turned away, when a gate-in names it, then `gate_stop_not_held` is returned and no visit exists.
- TC7 (integration) Given a stop whose receipt is on site on another visit, when gate-in names the stop, then `expected_receipt_on_site` is returned and the stop is still held.
- TC8 (integration) Given a stop whose receipt was voided meanwhile, when gate-in names the stop with that receipt, then `expected_receipt_not_submitted` is returned and the stop is still held.
- TC9 (integration) Given a gate-in with a `letInNote`, when it succeeds, then the stop's `decision_note` holds it.
- TC10 (integration) Given a gate-in with the same command id sent twice, when the second arrives, then there is one visit and one let-in.
- TC11 (unit) Given an old body with neither new field, when gate-in runs, then it behaves as before and its fingerprint is the old one.

**Out of scope:** the refusal of a plain gate-in for a held receipt; the door; the slots; the visit read; letting in on the screen.
**Depends on:** GS7.
**Size:** about 380 lines with tests.
**Recorded defaults:**
- The guard's own key for the visit stays `gate.visit.save`; letting a held vehicle in needs `gate.stop.edit` too (G3). The route's key is the gate-in's, so the second key is checked inside the command.
- The waiting charge counts from the visit's gate-in, which is the let-in instant. Time held is the stop's own figure (G2) and is never added.

## GS11: A plain gate-in is refused for a held receipt

Part of ADR-0025, amendment of 25 Dec 2026 (G1).

**Usual review.**

**Why.** A plain gate-in must not pass the hold by.

**Goal:** Gate-in refuses a receipt that has an open stop, unless it names that stop.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop-commands.ts` (`expected_receipt_held`).
**Generator:** none (a change to a command).
**Files:** `core/gate/application/gate-in.ts`, `core/gate/infra/gate-stop-repository.ts` (`findOpenStopsOfReceipts`), `core/gate/tests/integration/gate-in-held-receipt.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `assertReceiptsCanArrive` in `core/gate/application/gate-in.ts`.

What it does:
- After the receipts are checked, the open links of the named receipts are read in one query. A receipt with an open stop that gate-in does not name is refused with `expected_receipt_held`, naming the receipt. A receipt with no stop, or only a stop turned away, works as today.
- The README adds the refusal to the troubleshooting table, with the stale-stop row of the hold's recorded default ("ask the person in charge to turn the held stop away").

**Acceptance tests (integration)**
- TC1 Given a held stop for receipt A, when a plain gate-in names A, then `expected_receipt_held` is returned, no visit exists and the stop is still held.
- TC2 Given a held stop S for A, when a gate-in names another stop for B but also names A, then `expected_receipt_held` is returned for A.
- TC3 Given a receipt with no stop, or one whose stop was turned away, when a plain gate-in names it, then it succeeds as today.
- TC4 Given a held stop for A, when a gate-in names that stop and receipt A, then the refusal does not apply and it succeeds.
- TC5 Given a gate-in naming ten receipts, when it runs, then the open links are read in one query.

**Out of scope:** the let-in; the screens.
**Depends on:** GS10.
**Size:** about 220 lines with tests.
**Recorded defaults:** the refusal is checked before the visit is inserted, so a refused gate-in writes nothing.

## GS12: Read the stops and the stop reasons

Part of ADR-0025, amendment of 25 Dec 2026 (G2, G3, Q2).

**Usual review.**

**Why.** The gate page lists the vehicles held, with how long each has been held (Q2: no limit, only the figure). The screens and the handheld need the pack's words for the reasons.

**Goal:** Reads for the list of stops, one stop and the reasons.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` (`gateStopSchema`, `gateStopsSchema`, `gateStopReasonSchema`, `gateStopReadPaths`).
**Generator:** `query`, twice.
**Files:** `core/gate/application/read-gate-stops.ts` (new), `core/gate/application/read-stop-reasons.ts` (new), `core/gate/infra/gate-stop-repository.ts` (`findStops`, `countStops`, `findStopReceiptLinks`, `findStopPhotos`), `core/gate/domain/page-cursor.ts` (a cursor for stops), `core/gate/api/gate.controller.ts`, `core/gate/api/deps.ts`, `core/gate/tests/read-gate-stops.spec.ts` (new), `core/gate/tests/integration/gate-stop-reads.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/gate/application/read-gate-visit.ts` (paging, receipt numbers through one port call, strict parse of the answer) and `core/labelling/application/read-reprint-reasons.ts` with the route `reprint-reasons` in `core/labelling/api/labelling.controller.ts`.

What it does:
- `GET /v1/gate/stops` (`gate.stop.view`): one page, newest `stoppedAt` first, filtered by `status` (default `held`), with `total` of that status. Each row has the receipt numbers (one port call for the page; a number the caller cannot see is null), the photo ids, the decision, and `heldSeconds` with `asOf`. `GET /v1/gate/stops/:id` reads one, of any status.
- `GET /v1/gate/stop-reasons` (`gate.stop.view`): the pack's reasons with `label` from `stopReasonLabels` (the code when the host gives none) and `noteRequired`.
- The reads take the clock from `GateReadCaller.now`, an optional member that defaults to the system clock; a test passes a fixed one.

**Acceptance tests**
- TC1 (integration) Given a held stop for 40 minutes and a decided one, when the list is read with no status, then only the held one is there, with `heldSeconds` 2400 and `asOf` the fixed clock.
- TC2 (integration) Given a `let_in` stop, when it is read later, then `heldSeconds` is `decidedAt` minus `stoppedAt` and does not grow with the clock.
- TC3 (integration) Given 3 held stops and a page size of 2, when both pages are read, then the first has `nextPageToken`, the second has none, and `total` is 3 on both.
- TC4 (integration) Given a stop of a branch outside the caller's scope or of another tenant, when the list and the id are read, then it is not listed and its id reads "not found".
- TC5 (integration) Given a stop with two receipts and two photos, when it is read, then the row has both numbers and both photo ids in the order recorded.
- TC6 (integration) Given a stop whose receipt the caller cannot see, when it is read, then that receipt's number is null and the page does not fail.
- TC7 (unit) Given a bad `pageToken` or `status`, when the list is read, then WRITE-001 names the field.
- TC8 (unit) Given the host's reasons and labels, when the reasons are read, then each code has its label and flag; given no labels, the label is the code; given no reasons, the list is empty.
- TC9 (integration) Given a principal without `gate.stop.view`, when each route is called, then it is refused.

**Out of scope:** the stop on the visit reads; the functions for purchasing; screens.
**Depends on:** GS7.
**Size:** about 330 lines with tests.
**Recorded defaults:** page size default 50, as the on-site read. A stop is listed in the branches of the caller's scope, like the on-site list. The word for an unseen number is the screen's, from the catalogue (rule 8).

## GS13: The visit reads show the stop they came from

Part of ADR-0025, amendment of 25 Dec 2026 (G2).

**Usual review.**

**Why.** The gate page shows "Held 42 min" on the row of a vehicle that was let in from a stop. The figure comes from the server (7 Dec, D8).

**Goal:** The on-site read and the visit read fill `stop`, with `heldSeconds`.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-visit.ts` (`gateVisitSchema.stop`).
**Generator:** `query`.
**Files:** `core/gate/application/read-gate-visit.ts`, `core/gate/infra/gate-stop-repository.ts` (`findStopsByIds`), `core/gate/tests/integration/gate-reads.integration.spec.ts`, `core/gate/tests/integration/gate-visit-stop.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `withReceiptNumbers` in `core/gate/application/read-gate-visit.ts` (one query for each child list).

What it does: for a visit with `gate_stop_id`, one extra query for the page gives `stop` = `{ id, reasonCode, stoppedAt, heldSeconds }` with `heldSeconds` the visit's gate-in minus `stoppedAt`, never below zero. A visit with no stop has `stop` null.

**Acceptance tests (integration)**
- TC1 Given a visit let in 42 minutes after its stop was held, when the visit is read, then `stop.heldSeconds` is 2520 and the reason code and `stoppedAt` are there.
- TC2 Given a visit with no stop, when it is read, then `stop` is null.
- TC3 Given an on-site page of ten visits, three of them with stops, when it is read, then the stops are read in one query.
- TC4 Given a stop recorded after the gate-in by clock skew, when the visit is read, then `heldSeconds` is 0.
- TC5 Given the existing gate read tests, when they run, then they pass unchanged.

**Out of scope:** the stop reads; the door on the visit.
**Depends on:** GS10, GS12.
**Size:** about 220 lines with tests.
**Recorded defaults:** the reason label is not on the visit read: the screen takes labels from the stop reasons read.

## GS14: Gate answers purchasing: the newest stop and the stop a visit came from

Part of ADR-0025, amendment of 25 Dec 2026 (G4, G2).

**Usual review.**

**Why.** Purchasing shows the newest stop of an expected receipt on the board (G4) and the time held on the receiving screen (G2), and never reads gate tables. The host hands purchasing two functions of gate.

**Goal:** Gate exports `findNewestGateStops` (a stop only while no newer visit exists) and `findGateArrivals` also tells which stop a visit was let in from.
**Module:** core/gate. **Schema journal:** none.
**Contract:** none new. (The shapes are TypeScript types of the module.)
**Generator:** none.
**Files:** `core/gate/application/arrivals.ts`, `core/gate/application/gate-stops-of-receipts.ts` (new), `core/gate/infra/gate-stop-repository.ts` (`findStopLinksOfReceipts`), `core/gate/infra/gate-visit-repository.ts` (`findVisitLinks` also returns `gateStopId`), `core/gate/index.ts`, `core/gate/tests/arrivals.spec.ts`, `core/gate/tests/integration/gate-arrivals.integration.spec.ts`, `core/gate/tests/integration/gate-newest-stop.integration.spec.ts` (new).
**Copy this:** `core/gate/application/arrivals.ts` (one query, newest wins, id breaks a tie).

What it does:
- `GateArrival` gains `letInFromStop: { gateStopId, reasonCode, stoppedAt } | null`. The existing members and their meaning do not change, so the waiting status is untouched.
- `findNewestGateStops(tx, expectedReceiptIds)` returns a map from expected receipt id to the newest stop that names it (`gateStopId`, `status`, `reasonCode`, `stoppedAt`, `decidedAt`), and leaves out a receipt whose newest visit has a gate-in at or after the stop's `stoppedAt`. A receipt with no stop is absent. Both run in the caller's scope.

**Acceptance tests (integration)**
- TC1 Given a receipt with a held stop and no visit, when the newest stops are read, then its stop has status `held`.
- TC2 Given a stop turned away and no visit, when the newest stops are read, then the stop is there with status `turned_away` and its `decidedAt`.
- TC3 Given a stop let in and the visit created from it, when the newest stops and the arrivals are read, then the receipt has no stop in the first map, and the arrival names that stop in `letInFromStop`.
- TC4 Given a turned-away stop and then a later gate-in with no stop, when the newest stops are read, then none is returned.
- TC5 Given a visit that left and a later stop for the same receipt, when the newest stops are read, then the stop is returned.
- TC6 Given two stops for a receipt, the older turned away and the newer held, when they are read, then the newer is returned.
- TC7 Given a visit with no stop, when the arrivals are read, then `letInFromStop` is null.
- TC8 Given a receipt of a branch outside the caller's scope, when the newest stops are read, then it is absent.
- TC9 Given the existing arrivals tests, when they run, then they pass unchanged.

**Out of scope:** purchasing's use of them; wiring.
**Depends on:** GS10.
**Size:** about 220 lines with tests.
**Recorded defaults:**
- The record says purchasing gets the stop through "the port that already tells it about visits". That port returns visits only and a turned-away receipt has no visit, so the stop is a second function beside it, wired in the same ports object by the host.
- "Until a newer visit exists" is decided in gate (it owns both tables) by comparing the stop's `stoppedAt` with the visit's `gateInAt`.

## GS15: Gate answers purchasing: every visit of an expected receipt

Part of ADR-0025, amendment of 25 Dec 2026 (D3 of 7 Dec; R1 and R8 of the delivery received in parts).

**RBP reads before merge.** It decides which visit a waiting charge is counted from.

**Why.** `findGateArrivals` gives the newest visit of an expected receipt only. A delivery received in parts has several visits for one expected receipt, and an earlier part cannot find its own gate-in from the newest visit alone.

**Goal:** Gate exports `findGateVisitsOfReceipts`, which returns every visit of each expected receipt asked, oldest first.
**Module:** core/gate. **Schema journal:** none.
**Contract:** none new. (A TypeScript type of the module.)
**Generator:** none.
**Files:** `core/gate/application/visits-of-receipts.ts` (new), `core/gate/application/arrivals.ts` (unchanged; the shared row type may move to `core/gate/application/visit-link-rows.ts`, new), `core/gate/index.ts`, `core/gate/tests/visits-of-receipts.spec.ts` (new), `core/gate/tests/integration/gate-visits-of-receipts.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/gate/application/arrivals.ts` (one query over `findVisitLinks`, grouped by visit).

What it does: `findGateVisitsOfReceipts(tx, expectedReceiptIds)` returns a map from each asked expected receipt id to a list of its visits, oldest gate-in first (the visit id breaks a tie, as in `findGateArrivals`). Each entry is `{ gateVisitId, gateInAt, gateOutAt, expectedReceiptIds }`, the last being every expected receipt of that visit. A receipt with no visit is absent. One query, in the caller's scope. `findGateArrivals` is not changed.

**Acceptance tests**
- TC1 (integration) Given a receipt with two visits, the first left, when its visits are read, then both are listed, the first visit first, each with its gate-in and gate-out.
- TC2 (integration) Given a visit that brings receipts A and B, when A is asked, then the entry lists both A and B as the visit's expected receipts.
- TC3 (integration) Given two visits with the same gate-in instant, when they are read, then the smaller visit id comes first.
- TC4 (integration) Given a receipt with no visit, when it is asked, then it is absent from the map.
- TC5 (integration) Given a receipt of a branch outside the caller's scope, when it is asked, then it is absent.
- TC6 (integration) Given ten receipts asked, when they are read, then one query is made.
- TC7 (integration) Given the same data, when `findGateArrivals` is read, then it still gives the newest visit only.

**Out of scope:** purchasing's use of it (another lane's task); the host's export (wired with the other gate functions for purchasing).
**Depends on:** none.
**Size:** about 170 lines with tests.
**Recorded defaults:** a separate function and not a change of `findGateArrivals`, whose shape the waiting status and the board rely on.

## GS16: Purchasing reads the stop: board row and waiting status

Part of ADR-0025, amendment of 25 Dec 2026 (G2, G4).

**Usual review.**

**Why.** The inbound board shows the newest stop of each expected receipt, with its time and reason, and the receiving screen shows the time held beside the waiting charge. Purchasing reads them through its ports.

**Goal:** `readInboundBoard` fills `gateStop` and `readWaitingStatus` fills `heldStop`, through two optional ports.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/purchasing-read.ts` and `purchasing-waiting.ts` (`gateStop`, `heldStop`).
**Generator:** none.
**Files:** `core/purchasing/application/ports.ts` (`findNewestGateStops?`, `gateStopReasonLabels?`, and `letInFromStop?` on `GateArrival`), `core/purchasing/application/read-board.ts`, `core/purchasing/application/read-waiting-status.ts`, `core/purchasing/application/gate-stop-summary.ts` (new), `core/purchasing/tests/board-gate-stop.spec.ts` (new), `core/purchasing/tests/waiting-status.spec.ts`, `core/purchasing/tests/integration/inbound-board-gate-stop.integration.spec.ts` (new).
**Copy this:** how `core/purchasing/application/read-board.ts` already reads `findGateArrivals` for `arrivedAt` (`readReceivingFacts`), and `statusOf` in `read-waiting-status.ts`.

What it does:
- The three new port members are optional. Absent, `gateStop` and `heldStop` are null and nothing else changes.
- Board: one call of `findNewestGateStops` for the page's ids. `gateStop` is the summary with `reasonLabel` from `gateStopReasonLabels` (null when the map has no entry).
- Waiting status: the row's `heldStop` is the arrival's `letInFromStop` with `heldSeconds` = the visit's `gateInAt` minus `stoppedAt`, whole seconds, never below zero. The waiting seconds, the chargeable minutes and the amount are not touched: time held is never charged (G2).

**Acceptance tests**
- TC1 (unit) Given a port that returns a held stop for one board row, when the board is read, then that row has `gateStop` with status `held`, reason code, label and `stoppedAt`, and another row has null.
- TC2 (unit) Given no `findNewestGateStops`, when the board is read, then every row has `gateStop` null and the board is as before.
- TC3 (unit) Given a label map without the stop's code, when the board is read, then `reasonLabel` is null.
- TC4 (unit) Given a board page of 50 rows, when it is read, then `findNewestGateStops` is called once.
- TC5 (unit) Given an arrival let in from a stop held for 42 minutes, when the waiting status is read, then `heldStop.heldSeconds` is 2520 and the waiting seconds and the amount are the same as without a stop.
- TC6 (unit) Given an arrival with no stop, when the waiting status is read, then `heldStop` is null.
- TC7 (unit) Given a stop recorded after the gate-in by clock skew, when the waiting status is read, then `heldSeconds` is 0.
- TC8 (integration) Given a receipt whose newest event is a turned-away stop, when the board is read, then the row shows `turned_away` with `stage` still `expected`, and after a later gate-in it shows null.

**Out of scope:** the screens; the host; changing what the waiting charge counts from.
**Depends on:** GS1.
**Size:** about 300 lines with tests.
**Recorded defaults:** the stage of a receipt does not change with a stop (G4). The new ports are optional so purchasing builds before gate's functions exist.

## GS17: Host: wire the stop reasons and the gate functions for purchasing

Part of ADR-0025, amendment of 25 Dec 2026 (G3, G4; R8 of the delivery received in parts).

**Usual review.**

**Why.** Gate imports no module and does not open pack files, and purchasing never reads gate tables. The host reads the reasons from the pack and hands each module what it asks for.

**Goal:** The API host gives gate the pack's stop reasons and words, and gives purchasing the newest-stop function, the same words and the function that lists every visit of a receipt.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/modules/ports.ts`, `products/loomtiq/apps/api/src/modules/gate-ports.ts` (new: reads the topic, resolves the words once), `products/loomtiq/apps/api/src/modules/gate-ports.spec.ts` (new), `products/loomtiq/apps/api/src/modules/ports.spec.ts`.
**Copy this:** `products/loomtiq/apps/api/src/modules/labelling-ports.ts` (reads `label-reprint-reasons.json`, resolves English words through `englishText`) and its spec `labelling-ports.spec.ts`.

What it does:
- `gate-ports.ts` reads `gate/stop-reasons.json` of the edition's industry pack with `readPackTopic`, fails the start with the file name when it is invalid, and builds `stopReasons` and `stopReasonLabels`. A pack with no such file gives an empty list.
- `ports.ts`: `gatePorts(...)` adds `stopReasons` and `stopReasonLabels`; the purchasing ports gain `findNewestGateStops` (gate's function), `gateStopReasonLabels` (the same map) and `findGateVisitsOfReceipts` (gate's function; the purchasing side that uses it is another task).

**Acceptance tests**
- TC1 Given the apparel pack, when `gate.stopReasons()` is read, then it lists the five codes in file order and `stopReasonLabels` gives "Papers missing" for `papers_missing`.
- TC2 Given a pack with no `gate/stop-reasons.json`, when the host starts, then the list is empty and the host starts.
- TC3 Given a file with a code twice, when the host starts, then the start fails naming the file.
- TC4 Given the purchasing ports, when they are built, then `findNewestGateStops` and `findGateVisitsOfReceipts` are gate's functions and `gateStopReasonLabels` is the same map as gate's.
- TC5 Given the host's existing port specs, when they run, then they pass unchanged.

**Out of scope:** the clock for the schedule; demo roles.
**Depends on:** GS5, GS12, GS14, GS15, GS16.
**Size:** about 170 lines with tests.
**Recorded defaults:** the English words are resolved once at start, as for the reprint reasons. `ports.ts` is a file other lanes also change: this task merges one at a time with them and keeps both sides' additions.

## GS18: Gate screen port: the stop calls

Part of ADR-0025, amendment of 25 Dec 2026 (G1).

**Usual review.**

**Why.** The gate screen talks to a port that the HTTP client and the in-memory sample both implement.

**Goal:** `GateApi` has the stop calls, implemented by the HTTP client and by the memory API.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` and `gate-stop-commands.ts`.
**Generator:** none.
**Files:** `core/gate/ui/gate-api.ts`, `core/gate/ui/http-gate-api.ts`, `core/gate/ui/memory-gate-api.ts`, `core/gate/ui/gate-sample.ts`, `core/gate/ui/http-gate-api.spec.ts`, `core/gate/ui/memory-gate-api.spec.ts`, `core/gate/ui/index.ts`.
**Copy this:** `core/gate/ui/http-gate-api.ts` and `core/gate/ui/memory-gate-api.ts`, for the write-result shape and the lost-answer rule ("throws when the server did not judge the command"). The command paths live in the client, as `gateCommandPaths` does.

What it does:
- `GateApi` gains `stops(query?)`, `stop(id)`, `stopReasons()`, `holdVehicle(command)`, `turnVehicleAway(command)`, `turnHeldVehicleAway(command)`. The writes return `{ ok: true, stop } | { ok: false, failure }`.
- The memory API keeps stops in a list, applies the same rules (one open stop for a receipt, the note rule, the one-way change of a held stop), and its `recordGateIn` honours `gateStopId`.
- The sample has two reasons (one with `noteRequired`) and one held stop.

**Acceptance tests**
- TC1 Given the HTTP client, when `stops({ status: 'held' })` is called, then it asks `GET /v1/gate/stops?status=held` and returns the parsed page.
- TC2 Given a hold, when it is sent, then it posts to `/v1/gate/stops` and returns the stop; a refusal comes back as a failure body with its code.
- TC3 Given a network failure or a 5xx on a hold, when the call is made, then it throws, so the command can be sent again with the same id.
- TC4 Given the memory API, when a receipt that has an open stop is held again, then the failure has the code `expected_receipt_held`.
- TC5 Given the memory API, when a held stop is turned away twice, then the second is `gate_stop_not_held`.
- TC6 Given the memory API, when a gate-in names a held stop, then the stop is `let_in` and the visit has `stop`.
- TC7 Given the sample, when `stopReasons()` is called, then it has one reason with `noteRequired`.

**Out of scope:** drawing anything; the door and slot calls.
**Depends on:** GS1.
**Size:** about 250 lines with tests.
**Recorded defaults:** the in-memory rules copy the server's, as they already do for gate-in; the server is the judge. `gate-api.ts`, `gate-sample.ts` and the two clients are shared with the door and slot port tasks: those merge one at a time.

## GS19: Gate screen: hold or reject a vehicle, and the held list

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G2, G3, Q2).

**Usual review.**

**Why.** `GRN-Gate` draws "Reject vehicle". The guard needs to hold a vehicle with a reason, note and photos, the person in charge needs to turn one away, and everybody needs to see how long each vehicle has been held.

**Goal:** The gate screen has a "Hold vehicle" card and a "Reject vehicle" action, a list of the vehicles held with the time held, and shows the held time on the on-site rows of vehicles let in from a hold.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` and `gate-stop-commands.ts`.
**Generator:** `screen`. Read `platform/ui/DESIGN.md` first; `@loomtiq/ui` only, no `antd` import.
**Files:** `core/gate/ui/hold-vehicle-card.tsx` (new), `core/gate/ui/held-vehicles-table.tsx` (new), `core/gate/ui/stop-reason-fields.tsx` (new), `core/gate/ui/gate-screen.tsx`, `core/gate/ui/on-site-table.tsx`, `core/gate/ui/gate-sample.ts`, `core/gate/ui/gate-screen.stories.tsx`, `core/gate/ui/hold-vehicle-card.spec.ts` (new), `core/gate/ui/held-vehicles-table.spec.ts` (new), `core/gate/ui/index.ts`, catalogue keys `gate.stop.*` in `platform/i18n/src/en.ts`.
**Copy this:** `core/gate/ui/gate-in-form.tsx` (a form that sends one command id per intent and keeps it on a lost answer) and `core/gate/ui/visit-photos.tsx` for the photos.
**Order against other work:** after GP13, which changes `gate-screen.tsx`.

Mockup: `GRN-Gate` draws the "Reject vehicle" button. It draws no hold form and no held list: they follow the gate-in card and the on-site table of the same page, and the picture compares those parts.

What it does:
- `GateScreen` takes `stopReasons` (the loaded list) and `canHold` and `canTurnAway` (booleans from the page's keys). Without `stopReasons` the card is off with a reason line, as the weight fields are.
- "Hold vehicle": vehicle, driver, zero to ten expected receipts from the same choices as gate-in, reason (select), note (required when the reason says so), photos (the gate-in's uploader). "Reject vehicle" is the same form that sends `turn_vehicle_away`, shown only with `canTurnAway`.
- The held list ("Held at the gate"): one row per held stop, with vehicle, receipts, reason words, who held it, and the time held in hours and minutes as of the server's `asOf`; a row has "Turn away" (only with `canTurnAway`, asks for a reason first).
- The held figures refresh on load, after each action and with the waiting figures' interval, and do not tick live.
- An on-site row whose visit has `stop` says "Held 42 min" from `stop.heldSeconds`, beside its waiting figure.

**Acceptance tests**
- TC1 Given a vehicle and the reason `papers_missing`, when the guard sends "Hold", then the memory API has one held stop and the list shows it with "0 min".
- TC2 Given the reason `other` and an empty note, when "Hold" is pressed, then the note shows as required and nothing is sent.
- TC3 Given a hold whose answer was lost, when it is pressed again, then the same command id is sent and one stop exists.
- TC4 Given a person without `canTurnAway`, when the screen shows, then "Reject vehicle" and "Turn away" are not there, and "Hold vehicle" is.
- TC5 Given a held stop of 70 minutes as of the server's instant, when the list shows, then the row says "1 h 10 min".
- TC6 Given a refusal `expected_receipt_held`, when the hold is sent, then the card says in words which receipt is already held.
- TC7 Given a turn away from the list with a reason chosen, when it is sent, then the stop leaves the held list and the memory API shows it `turned_away`.
- TC8 Given an on-site visit whose `stop.heldSeconds` is 2520, when the table shows, then its row says "Held 42 min".
- TC9 Given no `stopReasons`, when the screen shows, then the hold card is off with its reason line and the rest of the screen works.
- TC10 Given the keyboard only, when the held rows are focused, then each action is reachable and its name includes the vehicle, and every chip and time says its state in words.
- TC11 Given the finished screen next to `GRN-Gate`, when they are compared, then the side-by-side picture is on the issue and the parts the mockup does not draw are named on it.

**Out of scope:** letting in; doors; the handheld; the page that loads the reasons.
**Depends on:** GS18.
**Size:** about 390 lines with tests.
**Recorded defaults:**
- "Reject vehicle" is a second button on the same card, not a second form, because the fields are the same (G1).
- Time held is the server's figure (`heldSeconds`), never computed in the screen (G2).
- No limit on the time held and no alert colour (Q2).

## GS20: Gate screen: let a held vehicle in, and the newest stop beside a receipt

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, G4, Q3).

**Usual review.**

**Why.** Letting in a held vehicle is a gate-in that names the stop. The gate page also shows the newest stop of an expected receipt, including a turned-away one, in the receipt picker (G4).

**Goal:** "Let in" on a held row fills the gate-in form from the stop, names the stop and records the gate-in with an optional note; the picker shows the newest stop beside a receipt.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` and `gate-visit-commands.ts`.
**Generator:** `screen`.
**Files:** `core/gate/ui/gate-screen.tsx`, `core/gate/ui/gate-api.ts` (`ExpectedReceiptChoice` gains the optional `newestStop`), `core/gate/ui/gate-in-form.tsx`, `core/gate/ui/arrival-scan.tsx` (the preset type `GateInPreset`), `core/gate/ui/held-vehicles-table.tsx`, `core/gate/ui/gate-in-footer.tsx`, `core/gate/ui/gate-in-footer.spec.ts`, `core/gate/ui/gate-screen.stories.tsx`, `core/gate/ui/let-in-held.spec.ts` (new), catalogue keys `gate.stop.letIn.*` in `platform/i18n/src/en.ts`.
**Copy this:** how a scanned gate pass presets the form in `core/gate/ui/arrival-scan.tsx` (`GateInPreset`).
**Order against other work:** after GP13, which changes `gate-screen.tsx`.

Mockup: `GRN-Gate` draws the gate-in card this changes. It draws no let-in banner and no stop line in the picker; the picture compares the card and names these additions.

What it does:
- "Let in" (shown with `canTurnAway`, which stands for `gate.stop.edit`) presets vehicle, driver and the stop's receipts, shows a banner "Held for <reason>", and keeps every field editable (Q3). The receipt picker stays open: the papers may have been corrected. A stop with no receipt presets none, and the form needs at least one receipt picked and says so.
- The gate-in command then carries `gateStopId` and the optional "Note for the let-in" field.
- The receipt picker shows, beside a receipt whose newest stop is `newestStop`, the line "Turned away 09:40: Seal broken" or "Held 09:40: Papers missing", on the branch clock, until the server sends none (G4).
- After the gate-in the stop leaves the held list and the visit appears on site with its held time. A refusal `gate_stop_not_held` says that someone decided already and reloads the held list; `expected_receipt_held` names the receipt; `gate_stop_edit_required` says the right is missing.

**Acceptance tests**
- TC1 Given a held stop with receipts A and B, when "Let in" is pressed, then the form shows both ticked, the banner names the reason, and nothing is sent yet.
- TC2 Given the form with B unticked and C ticked, when "Gate in" is pressed, then the command has `gateStopId` and receipts A and C.
- TC3 Given a note typed, when "Gate in" is pressed, then the command has `letInNote`.
- TC4 Given a stop turned away by someone else, when "Gate in" is pressed, then the screen says it was decided already and the held list reloads.
- TC5 Given a person without `canTurnAway`, when the held row shows, then "Let in" is not on it.
- TC6 Given a gate-in with a stop whose answer was lost, when it is pressed again, then the same command id is sent and one visit exists.
- TC7 Given a plain gate-in, when it is sent, then the command has no `gateStopId`, as before.
- TC8 Given a stop with no receipt, when "Let in" is pressed and no receipt is picked, then the screen asks for one and sends nothing.
- TC9 Given a choice whose `newestStop` is a turned-away stop, when the picker shows, then it reads "Turned away 09:40: Seal broken" beside the receipt; given a choice with none, nothing is added.
- TC10 Given the keyboard only, when the banner and the picker line are reached, then they are read as text with their state and the "Let in" action names its vehicle.
- TC11 Given the finished card next to `GRN-Gate`, when they are compared, then the side-by-side picture is on the issue.

**Out of scope:** doors at gate-in; the handheld; the page that builds the choices.
**Depends on:** GS19.
**Size:** about 300 lines with tests.
**Recorded defaults:** the form's seal, weights and checks are not carried from the stop: a stop holds vehicle, driver, reason, note and photos only (Q4).

## GS21: Web gate page: the stop reasons, the held list, the keys

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, G4).

**Usual review.**

**Why.** The gate page loads what the screen needs and passes the person's keys.

**Goal:** The web gate page loads the stop reasons, passes `canHold` and `canTurnAway`, and gives the receipt choices their newest stop.
**Module:** products/loomtiq/apps/web. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` and `purchasing-read.ts` (`gateStop` of the board row).
**Generator:** none.
**Files:** `products/loomtiq/apps/web/src/modules/gate/gate-page.tsx`, `products/loomtiq/apps/web/src/modules/gate/use-stop-reasons.ts` (new), `products/loomtiq/apps/web/src/modules/gate/gate-stops.spec.tsx` (new), `products/loomtiq/apps/web/src/modules/gate/gate-page.spec.tsx`.
**Copy this:** `products/loomtiq/apps/web/src/modules/gate/gate-page.tsx` itself (it loads the weight units with `useWeightUnits` and shows a retry) and `products/loomtiq/apps/web/src/modules/labelling/reprint-reasons-api.ts`.
**Order against other work:** after GP12 and GP13, which change `gate-page.tsx`.

What it does:
- `use-stop-reasons.ts` reads `GET /v1/gate/stop-reasons` once; a failed read passes no reasons and the card says why.
- The expected receipt choices are built from the board rows as today and carry the row's `gateStop` as `newestStop`.
- `allows(menu, 'gate.stop.save')` gives `canHold`; `allows(menu, 'gate.stop.edit')` gives `canTurnAway`.
- The route stays on `gate.visit.view`: the registry keeps one key per route.

**Acceptance tests**
- TC1 Given the guard's keys, when the page loads, then it shows "Hold vehicle" and not "Reject vehicle".
- TC2 Given the supervisor's keys, when the page loads, then it shows both and "Let in" on a held row.
- TC3 Given a failed read of the reasons, when the page loads, then the hold card is off with its reason and the page loads.
- TC4 Given no `gate.stop.view`, when the page loads, then the held list is not requested.
- TC5 Given a board row with a turned-away `gateStop`, when the choices are built, then its choice has `newestStop` with the status, reason label and time; a row with none has no `newestStop`.
- TC6 Given the existing gate page specs, when they run, then they pass.

**Out of scope:** a route for stops alone; the menu (no new item: the stop is on the gate page).
**Depends on:** GS17, GS20.
**Size:** about 240 lines with tests.
**Recorded defaults:** stops live on the gate page and not on a page of their own, as the mockup draws the gate there.

## GS22: Receiving screen: the time held beside the waiting charge

Part of ADR-0025, amendment of 25 Dec 2026 (G2).

**Usual review.**

**Why.** G2 says the receiving screen shows the time held beside the waiting charge, with its reason, so that a hold cannot hide a wait. After confirm the panel reads the recorded charge and no longer calls the waiting status, so the held time needs a source after confirm too.

**Goal:** The waiting panel says "Held at the gate for 42 min: papers missing" beside the waiting figures, before and after confirm.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/purchasing-waiting.ts` (`heldStop` on the waiting status).
**Generator:** `screen`.
**Files:** `core/purchasing/ui/waiting-panel.tsx`, `core/purchasing/ui/waiting-panel.spec.tsx` (new), `core/purchasing/ui/memory-purchasing-read-api.ts`, catalogue keys `purchasing.waiting.held*` in `platform/i18n/src/en.ts`.
**Copy this:** `core/purchasing/ui/waiting-panel.tsx` itself and the "within free time" line.

Mockup: `GRN-Receiving` draws no waiting panel and no held line, so none can be compared; the line follows the existing waiting panel, and the issue says so.

What it does:
- `readFigures`: while the receipt is open it reads the status as today. After confirm it reads the recorded charge as today and also the waiting status (its phase is `unloaded`) only for `heldStop`.
- The `charge` kind of `WaitingFigures` gains `heldStop`. When the second read fails or has no row, the panel shows the charge and no held line.
- The held line shows hours and minutes of `heldSeconds` and the reason label, or the code when the label is null. It is a figure of its own, never added to the waiting time or the charge.

**Acceptance tests**
- TC1 Given a status with `heldStop` of 2520 seconds and the label "Papers missing", when the panel shows, then it says "Held at the gate for 42 min: Papers missing" beside the waiting time.
- TC2 Given a confirmed receipt with a recorded charge and a status with `heldStop`, when the panel shows, then it shows the charge and the held line.
- TC3 Given a confirmed receipt whose status read fails, when the panel shows, then the charge shows and no held line.
- TC4 Given a status with no `heldStop`, when the panel shows, then there is no held line and the panel is as before.
- TC5 Given a null label, when the panel shows, then the line shows the code.
- TC6 Given a held time of 3 h 5 min, when the panel shows, then the line says "3 h 5 min".
- TC7 Given the waiting time and the charge, when a stop is present, then they are the same figures as without one.
- TC8 Given the keyboard only, when the panel is reached, then the held line is read as text with its reason and no meaning is carried by colour.

**Out of scope:** the host and the figures; a debit note (D10); the board.
**Depends on:** GS1.
**Size:** about 220 lines with tests.
**Recorded defaults:** the held time uses `formatHoursMinutes` of `@loomtiq/ui/form`, as the waiting time does. The receiving screen already reads the waiting status with `purchasing.expected-receipt.view`, so no new key. `memory-purchasing-read-api.ts` is also edited by the board task: they merge one at a time.

## GS23: Inbound board: the newest stop of an expected receipt

Part of ADR-0025, amendment of 25 Dec 2026 (G4).

**Usual review.**

**Why.** An expected receipt whose vehicle was held or turned away stays `submitted` and stays on the board. Planning staff must see why it has not been received, with its time.

**Goal:** A board row shows a chip with the newest stop's reason words and time, until a newer visit exists.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/purchasing-read.ts` (`gateStop` on the board row).
**Generator:** `screen`.
**Files:** `core/purchasing/ui/inbound-cells.tsx`, `core/purchasing/ui/inbound-table.tsx`, `core/purchasing/ui/inbound-board.stories.tsx`, `core/purchasing/ui/inbound-cells.spec.ts` (new), `core/purchasing/ui/memory-purchasing-read-api.ts`, catalogue keys `purchasing.inbound.gateStop.*` in `platform/i18n/src/en.ts`.
**Copy this:** the existing arrival cell in `core/purchasing/ui/inbound-cells.tsx`.

Mockup: `GRN-Inbound` draws no stop chip; it follows the arrival cell of the same table, and the issue says so with a picture of the table.

What it does:
- In the stage cell, under the stage chip: "Held at the gate: <reason>, 09:40" for `held`, "Turned away: <reason>, 09:40" for `turned_away`. The time is the stop's `decidedAt` for a turned-away stop and `stoppedAt` for a held one, on the branch clock (`useBranchClock`).
- No new column and no new filter. A null `gateStop` draws nothing.

**Acceptance tests**
- TC1 Given a row with a held stop, when the table shows, then the cell says "Held at the gate: Papers missing" with the time of the hold.
- TC2 Given a turned-away stop, when the table shows, then it says "Turned away" with the decision's time and the stage chip still says "Expected".
- TC3 Given a row with no stop, when the table shows, then the cell is as before.
- TC4 Given a stop whose label is null, when the table shows, then the code shows.
- TC5 Given a row with a stop in a late stage, when the table shows, then the chip is shown as the server sent it (the server decides).
- TC6 Given the stories, when they are listed, then the board has one row with a held stop and one with a turned-away stop.
- TC7 Given the keyboard only, when the cell is reached, then the chip is read as text with its state ("Held", "Turned away") and not by colour alone.
- TC8 Given the finished table next to `GRN-Inbound`, when they are compared, then the picture is on the issue.

**Out of scope:** the dock schedule; a "held" filter or tile (later); telling the supplier (G4).
**Depends on:** GS1.
**Size:** about 190 lines with tests.
**Recorded defaults:** the supplier portal shows nothing of it (ADR-0031 D6).

## GS24: Contract: the dock door and the door of a visit

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**RBP reads before merge.** It is a contract.

**Why.** The door master, the door given to a vehicle and the reads that show it are written once here.

**Goal:** The contract of the dock door (master) and of the door of a visit, with the optional door on gate-in.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/gate-dock-door.ts` (new), `core/contracts/src/gate-dock-door-commands.ts` (new), `core/contracts/src/gate-visit.ts`, `core/contracts/src/gate-visit-commands.ts`, `core/contracts/src/index.ts`, `core/contracts/tests/gate-dock-door.spec.ts` (new), `core/contracts/tests/gate-visit.spec.ts`.
**Copy this:** `core/contracts/src/purchasing-waiting-commands.ts` (a record saved in place with `expectedVersion`: null to create) and `core/contracts/src/gate-visit.ts`.

What the files hold:
- `gate-dock-door.ts`: `dockDoorLimits` (`codeLength` 20, `nameLength` 60); `dockDoorStatuses` = `active`, `inactive`; `dockDoorSchema` (id, code, name, status, `version`, `vehicleOnDoor` nullable `{ gateVisitId, vehicleRef }`); `dockDoorsQuerySchema` (`status` optional, `pageSize`); `dockDoorsSchema` (rows, `total`); `visitDockDoorSchema` = `{ id, code, name, assignedAt }`; path `/v1/gate/dock-doors`.
- `gate-dock-door-commands.ts`: `saveDockDoorSchema` (envelope, `dockDoorId` optional, `expectedVersion` null for a new door, `code`, `name`, `status`); `assignDockDoorSchema` (envelope, `gateVisitId`, `dockDoorId`); results; `dockDoorErrors`: `dock_door_not_found`, `dock_door_code_taken`, `dock_door_inactive`, `dock_door_in_use`, `dock_door_occupied`, `dock_door_unchanged`.
- `gate-visit-commands.ts`: `recordGateInSchema` gains `dockDoorId` `.optional()`.
- `gate-visit.ts`: `gateVisitSchema` gains `dockDoor: visitDockDoorSchema.nullable().default(null)`: null is a vehicle on site that waits for a door.

**Acceptance tests (unit)**
- TC1 Given a new door with a code and a name, when it is parsed, then it parses with `expectedVersion` null; a code of 21 characters or an empty name fails.
- TC2 Given an edit with `dockDoorId` and no `expectedVersion`, when it is parsed, then it fails (the version guards an in-place change).
- TC3 Given an old gate-in body, when it is parsed, then it has no `dockDoorId` key and the fingerprint is unchanged.
- TC4 Given a visit read with no `dockDoor`, when it is parsed, then `dockDoor` is null; with a door it needs `assignedAt`.
- TC5 Given an unknown door status, when it is parsed, then it fails.
- TC6 Given `assignDockDoorSchema` without `gateVisitId`, when it is parsed, then it fails.

**Out of scope:** the slot contract; any code in gate.
**Depends on:** GS1.
**Size:** about 200 lines.
**Recorded defaults:**
- Inactivating a door is a save with `status: inactive` at the version read, as a printer is changed. There is no delete (rule 7).
- The door code is unique among a branch's doors, compared without regard to case, stored as typed and trimmed.

## GS25: Schema, turn 2: the dock door and the door of a visit

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**RBP reads before merge.** It is a schema change.

**Why.** A dock door is master data of the branch, in gate. The door of a visit is rows of its own: a change of door adds a row, the visit row is not touched (D3 of 7 Dec stands), and the database refuses a second vehicle on a door.

**Goal:** `gate_dock_door` and `gate_visit_door` with row-level security, the one-vehicle index and a current-door index.
**Module:** core/gate. **Schema journal:** turn 2: `0010_dock_door_and_visit_door` and `0011_dock_door_and_visit_door_row_level_security`, after `0009`.
**Contract:** merged first: `dockDoorStatuses`, `dockDoorLimits` in `core/contracts/src/gate-dock-door.ts`.
**Generator:** `migration`, as for the stop schema.
**Files:** `core/gate/infra/schema.ts`, `core/gate/infra/migrations/0010_dock_door_and_visit_door.sql`, `0011_dock_door_and_visit_door_row_level_security.sql`, `meta/_journal.json`, `meta/0010_snapshot.json`, `meta/0011_snapshot.json`, `core/gate/infra/dock-door-repository.ts` (new: `insertDockDoor`, `findDockDoorById`, `lockDockDoor`, `findDockDoors`), `core/gate/infra/visit-door-repository.ts` (new: `insertVisitDoor`, `clearDoorOfVisits`, `findDoorsOfVisits`, `findVehicleOnDoor`), `core/gate/tests/integration/gate-tables.integration.spec.ts`, `core/gate/tests/integration/dock-door-tables.integration.spec.ts` (new).
**Copy this:** the `printer` table of `core/labelling/infra/schema.ts` (a branch master with a version and a status) and its migration pair; `gateVisitExpectedReceipt` in `core/gate/infra/schema.ts` (a flag with a partial unique index); `core/inventory/infra/material-request-repository.ts` for a row lock taken with `.for('update')`.

Tables (each has `id`, standard columns, branch scope):
- `gate_dock_door`: `code`, `name`, `status` (check `active` or `inactive`); unique `(tenant_id, branch_id, lower(code))` named `gate_dock_door_code_uidx` (an expression index written with drizzle's `sql` helper, no raw SQL file; `core/labelling/infra/schema.ts` has the precedent); unique `(tenant_id, branch_id, id)` for the foreign keys.
- `gate_visit_door`: `gate_visit_id`, `dock_door_id`, `assigned_by_id`, `assigned_by_name`, `assigned_at`, `on_door` boolean default true. Composite foreign keys to the visit and the door (`restrict`). Partial unique `gate_visit_door_one_vehicle_uidx` on `(tenant_id, dock_door_id)` where `on_door`; partial unique `gate_visit_door_current_uidx` on `(tenant_id, gate_visit_id)` where `on_door` (a visit has one current door). A plain index on `(tenant_id, gate_visit_id)`.
- `schema.ts` exports the two index names (`DOCK_DOOR_CODE_INDEX`, `DOOR_ONE_VEHICLE_INDEX`) for the commands that map a violation.
- `lockDockDoor(tx, id)` is `select … for update` of the door row, used by every command that must hold the door.

**Acceptance tests (integration)**
- TC1 Given a door `DOCK-1` in a branch, when a door `dock-1` is inserted in the same branch, then it is refused on `gate_dock_door_code_uidx`; the same code in another branch is accepted.
- TC2 Given a door with a status other than the two, when it is inserted, then the database refuses it.
- TC3 Given a vehicle on door 1, when a second vehicle is given door 1, then it is refused on `gate_visit_door_one_vehicle_uidx`.
- TC4 Given a vehicle whose row has `on_door` false, when another vehicle takes the door, then it is accepted.
- TC5 Given one visit with a current door, when a second current row is inserted for it, then it is refused on `gate_visit_door_current_uidx`; after the first is cleared, the second is accepted.
- TC6 Given a door of another branch, when a visit's door row names it, then the composite foreign key refuses the row.
- TC7 Given each of the two tables, when the two-tenant isolation suite runs, then each passes.
- TC8 Given two transactions that lock the same door, when the second tries, then it waits for the first to end.
- TC9 Given the two migrations, when `pnpm db:migrate:check` and `pnpm db:rls:check` run, then both pass.

**Out of scope:** commands and reads; the slot tables.
**Depends on:** GS6, GS24.
**Size:** about 360 lines, most of them migration and snapshot.
**Recorded defaults:** the lock is a repository function, so that no command writes its own lock query. The flag is `on_door` and not a gate-out time: the one-vehicle rule is an index, as `on_site` is for the expected receipt.

## GS26: Door master: save, inactivate, and the door keys

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**RBP reads before merge.** It adds permission keys.

**Why.** The branch keeps its doors in gate. A door is inactivated and never deleted, and inactivating is refused while a vehicle is on it.

**Goal:** The command `save_dock_door` under `gate.dock-door.save`; the keys `gate.dock-door.view` and `gate.dock-door.save` are registered here.
**Module:** core/gate. **Schema journal:** none (uses turn 2).
**Contract:** merged first, in `core/contracts/src/gate-dock-door.ts` and `gate-dock-door-commands.ts` (`saveDockDoorSchema`, `dockDoorErrors`).
**Generator:** `command`.
**Files:** `core/gate/domain/permissions.ts` (`gateDockDoorView`, `gateDockDoorSave`), `core/gate/application/save-dock-door.ts` (new), `core/gate/application/dock-door-in-use.ts` (new), `core/gate/api/gate.controller.ts` (route `POST /v1/gate/dock-doors`), `core/gate/index.ts`, `core/gate/tests/permissions.spec.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/integration/dock-door-save.integration.spec.ts` (new), `core/gate/README.md`, `core/gate/AGENTS.md`.
**Copy this:** `core/labelling/application/save-printer.ts` (a branch master saved in place at a version).

What it does:
- Keys (group `master`, menu `dock-door`, label "Dock doors"). Added to `permissions`.
- `save_dock_door` at the active branch: no `dockDoorId` creates (`expectedVersion` null); with one, it updates code, name and status at the version read, with the audit trail; a stale version is the usual version conflict. A code in use in the branch is `dock_door_code_taken` (a unique violation on the code index).
- Inactivating: the command takes the door lock (`lockDockDoor`) and refuses with `dock_door_in_use` while a row of `gate_visit_door` has `on_door` for it. An inactive door can be made active again.
- The check is a function of gate's application layer: the where-used registry of `platform/write` serves `executeWrite` records and gate uses `executeCommand`.

**Acceptance tests (integration)**
- TC1 Given a new door, when it is saved, then it is `active` with version 1 and an audit row.
- TC2 Given the code `DOCK-1` in use, when a new door `dock-1` is saved, then `dock_door_code_taken` is returned.
- TC3 Given a rename at the version read, when it is saved, then it succeeds and the version rises; at a stale version, the conflict is returned and nothing changes.
- TC4 Given a vehicle on the door, when the door is saved inactive, then `dock_door_in_use` is returned and the door stays active.
- TC5 Given no vehicle on it, when the door is saved inactive and then active again, then each save succeeds.
- TC6 Given a vehicle being given the door in another transaction at the same time as the inactivation, when both run, then one waits for the other and the result is consistent (inactive with no vehicle, or occupied and still active).
- TC7 Given a principal with `gate.dock-door.view` only, when the save route is called, then it is refused.
- TC8 Given the same command id and body twice, when the second arrives, then there is one door.
- TC9 Given `supplierRoleKeys`, when it is read, then it holds none of the keys `gate.dock-door.*`.

**Out of scope:** the read of the doors; an open slot on the door (the slot change task adds that refusal); assigning; screens.
**Depends on:** GS24, GS25.
**Size:** about 300 lines with tests.
**Recorded defaults:** a door is not deleted and its code is not reused (inactive doors keep their code). Until slots exist the refusal has one cause.

## GS27: Door master: read the doors

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**Usual review.**

**Why.** The gate page and the door master screen list the branch's doors and show which has a vehicle.

**Goal:** `GET /v1/gate/dock-doors` under `gate.dock-door.view`.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-door.ts` (`dockDoorsSchema`).
**Generator:** `query`.
**Files:** `core/gate/application/read-dock-doors.ts` (new), `core/gate/infra/dock-door-repository.ts`, `core/gate/api/gate.controller.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/integration/dock-door-reads.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/labelling/application/read-printers.ts`.

What it does: the branch's doors in code order with an optional `status` filter, and for each door the vehicle on it (`vehicleOnDoor`: the visit id and vehicle reference, or null) from the current `gate_visit_door` row, in one query for the page.

**Acceptance tests (integration)**
- TC1 Given three doors, one with a vehicle, when they are read, then each has its status and version and one has its vehicle.
- TC2 Given doors in two branches, when the active branch's doors are read, then only its doors are listed.
- TC3 Given `status: active`, when the doors are read, then inactive doors are left out.
- TC4 Given a vehicle that left, when the doors are read, then its door shows no vehicle.
- TC5 Given a principal without `gate.dock-door.view`, when the route is called, then it is refused.

**Out of scope:** the save command; screens.
**Depends on:** GS26.
**Size:** about 200 lines with tests.
**Recorded defaults:** the list is not paged: a branch has few doors, and `total` is the number of rows.

## GS28: Give or change the door of a vehicle on site

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**Usual review.**

**Why.** A vehicle that is on site waits for a door, gets one, and may be moved. A change of door adds a row and leaves the visit alone.

**Goal:** The command `assign_dock_door`, under `gate.visit.edit`, gives a vehicle on site a free door or moves it to another.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-door-commands.ts` (`assignDockDoorSchema`, `dockDoorErrors`).
**Generator:** `command`.
**Files:** `core/gate/application/assign-dock-door.ts` (new), `core/gate/infra/visit-door-repository.ts`, `core/gate/api/gate.controller.ts` (route `POST /v1/gate/visits/:id/dock-door`), `core/gate/index.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/integration/assign-dock-door.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/gate/application/gate-out.ts` (an update guarded by the visit's state) and `core/gate/application/gate-in.ts` (mapping a unique violation).

What it does:
- At the active branch: the visit must be on site in the branch (else `gate_visit_not_found` or `gate_visit_already_out`); the door must be of the branch (`dock_door_not_found`) and active (`dock_door_inactive`).
- The door row is locked first; then the visit's current row is cleared (`on_door` false) if there is one and a new row is inserted with the person and the instant. The same door as the current one is `dock_door_unchanged`.
- A second vehicle on the door is refused: the pre-read says `dock_door_occupied` and the unique index is the final guard.
- The visit row is not written. The audit row names the visit, the old door and the new door. The route refuses a body whose `gateVisitId` differs from the address.

**Acceptance tests (integration)**
- TC1 Given a vehicle on site with no door, when door 1 is given, then it has a current row with the person and the server's instant, and the visit row is unchanged.
- TC2 Given a vehicle on door 1, when door 2 is given, then door 1's row has `on_door` false, door 2's row is current, and door 1 is free for another vehicle.
- TC3 Given door 1 with another vehicle, when it is given to a second vehicle, then `dock_door_occupied` is returned and no row is written.
- TC4 Given two guards who give the last free door to two vehicles at once, when both run, then one succeeds and one gets `dock_door_occupied`.
- TC5 Given an inactive door, an unknown one and one of another branch, when each is given, then the answers are `dock_door_inactive`, `dock_door_not_found` and `dock_door_not_found`.
- TC6 Given a vehicle that has left, when a door is given, then `gate_visit_already_out` is returned.
- TC7 Given the same door again, when it is given, then `dock_door_unchanged` is returned.
- TC8 Given a principal with `gate.visit.save` only, when the route is called, then it is refused.
- TC9 Given the same command id and body twice, when the second arrives, then there is one row.

**Out of scope:** the door at gate-in and freeing it at gate-out; unloading (purchasing does not know doors).
**Depends on:** GS26.
**Size:** about 340 lines with tests.
**Recorded defaults:** starting to unload does not need a door (G5). The guard may give any free door, whatever slot is booked on it (G6: a slot does not bind the gate).

## GS29: Gate-in gives a door, gate-out frees it, the visit reads show it

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**Usual review.** It changes gate-in and gate-out, but not their instants.

**Why.** The door may be given at gate-in (with `gate.visit.save`), the door is freed when the vehicle leaves, whoever records it, and the gate page must read the door and say "waiting for a door".

**Goal:** Gate-in accepts `dockDoorId`; every gate-out path clears the flag; the visit reads carry `dockDoor`.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-door.ts` and `gate-visit.ts` (`dockDoor`, `dockDoorId`).
**Generator:** none.
**Files:** `core/gate/application/gate-in.ts`, `core/gate/application/read-gate-visit.ts`, `core/gate/infra/gate-visit-repository.ts` (`recordVisitsGateOut` clears the door flag), `core/gate/infra/visit-door-repository.ts`, `core/gate/tests/gate-in.spec.ts`, `core/gate/tests/integration/gate-in-door.integration.spec.ts` (new), `core/gate/tests/integration/gate-out.integration.spec.ts`, `core/gate/tests/integration/gate-in-voided-visit.integration.spec.ts`, `core/gate/README.md`.
**Copy this:** `recordVisitsGateOut` in `core/gate/infra/gate-visit-repository.ts` (it already clears `on_site` for the links of the visits that left).

What it does:
- With `dockDoorId`: after the visit is inserted, the door is locked and checked as for the assignment (found, active, free) and a row is inserted. A failure rolls the gate-in back with its code. Without it, the vehicle waits for a door.
- `recordVisitsGateOut` also clears `on_door` of the visits that left, with `on_site`. Both the guard's gate-out and `gateOutVoidedVisits` go through it, so both free the door.
- The on-site read and the visit read carry `dockDoor` (`id`, `code`, `name`, `assignedAt`) from the current row, one extra query for the page, or null.

**Acceptance tests (integration)**
- TC1 Given a gate-in with a free door, when it is recorded, then the visit has a current row for it and the read shows its code.
- TC2 Given a gate-in with an occupied door, when it is sent, then `dock_door_occupied` is returned and no visit exists.
- TC3 Given a gate-in with an inactive or unknown door, when it is sent, then it is refused and no visit exists.
- TC4 Given a gate-in with no door, when the visit is read, then `dockDoor` is null.
- TC5 Given a vehicle on door 1, when the guard records its gate-out, then door 1 is free and the row's `on_door` is false.
- TC6 Given a vehicle on door 1 whose receipts are all voided, when the same vehicle is gated in again, then the old visit is gated out and door 1 is free for the new visit.
- TC7 Given a vehicle that changed door twice, when it leaves, then no row of it has `on_door` true.
- TC8 Given an old gate-in body with no `dockDoorId`, when it is sent, then it behaves and fingerprints as before.
- TC9 Given the on-site list with ten vehicles, when it is read, then the doors are read in one query.
- TC10 Given a vehicle that left, when its visit is read, then it still shows the last door it had.

**Out of scope:** the slots; the screen.
**Depends on:** GS10, GS28.
**Size:** about 350 lines with tests.
**Recorded defaults:** a visit that left reads the last door it had (the most recent row by `assigned_at`). "Waiting for a door" is a vehicle on site with `dockDoor` null: no stored state.

## GS30: Demo roles for stops and doors, and the demo doors

Part of ADR-0025, amendment of 25 Dec 2026 (G3, G5).

**RBP reads before merge.** It decides who may turn a vehicle away and who may keep doors.

**Why.** A demo has to show the hold, the turn away and the doors with the right people. No demo role is "in charge of the gate" today, so one is added, and the demo needs doors to show a vehicle waiting for one.

**Goal:** The gate guard may hold a vehicle and read stops and doors; a new gate supervisor may also turn away, let in and keep doors; the seed saves three doors.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/demo/seed-data.ts`, `products/loomtiq/apps/api/src/demo/seed-documents.ts`, `products/loomtiq/apps/api/src/demo/grants.ts` (`NEEDED_SEED_KEYS` gains `gate.dock-door.save`, which the seed command needs), `products/loomtiq/apps/api/src/demo/seed.spec.ts`.
**Copy this:** the `gate-guard` entry of `demoRoles` in `products/loomtiq/apps/api/src/demo/seed-data.ts`, the test `DEMO-T05 TC1` in `seed.spec.ts`, and `saveDemoWaitingTerms` in `seed-documents.ts`.

What it does:
- `gate-guard` gains `gate.stop.view`, `gate.stop.save` and `gate.dock-door.view`.
- A new role `gate-supervisor` ("Gate supervisor", the person in charge): every key of the guard, plus `gate.stop.edit` and `gate.dock-door.save`.
- `receiving-clerk` gains `gate.dock-door.view`.
- The seed saves `DOCK-1`, `DOCK-2`, `DOCK-3` ("Dock 1" to "Dock 3") at the demo branch through `save_dock_door`; a second run changes nothing.

**Acceptance tests**
- TC1 Given the seed, when the guard's keys are read, then it holds exactly its old keys plus the three above, and every key is registered in the catalogue.
- TC2 Given the seed, when the supervisor's keys are read, then it holds the guard's keys plus `gate.stop.edit` and `gate.dock-door.save`.
- TC3 Given the seed, when the other roles are read, then none but the supervisor holds a `gate.stop.edit` or `gate.dock-door.save`, and the clerk has the door view.
- TC4 Given a fresh seed, when it has run, then the branch has three active doors with those codes.
- TC5 Given a second seed run, when it finishes, then the roles and doors are not duplicated and no error is raised.
- TC6 Given `supplierRoleKeys`, when it is read, then it holds none of the `gate.stop.*` and `gate.dock-door.*` keys.

**Out of scope:** slot keys (the host clock task); creating demo users.
**Depends on:** GS7, GS26.
**Size:** about 190 lines with tests.
**Recorded defaults:**
- The guard holds `gate.stop.save` and not `gate.stop.edit`: a guard holds, the person in charge turns away (G3). A site with one person gives that person the supervisor role.
- Three doors match the mockup's schedule. Only the supervisor keeps doors: they are branch master data. The key sets are written out in the role, as the others are.

## GS31: Gate screen port: the door calls

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**Usual review.**

**Why.** The gate screen and the door master screen talk to the same port.

**Goal:** `GateApi` has the door calls, implemented by the HTTP client and the memory API.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-door.ts` and `gate-dock-door-commands.ts`.
**Generator:** none.
**Files:** `core/gate/ui/gate-api.ts`, `core/gate/ui/http-gate-api.ts`, `core/gate/ui/memory-gate-api.ts`, `core/gate/ui/gate-sample.ts`, `core/gate/ui/http-gate-api.spec.ts`, `core/gate/ui/memory-gate-api.spec.ts`, `core/gate/ui/index.ts`.
**Copy this:** `core/labelling/ui/use-printers.ts` and the printers calls of the labelling HTTP API for a master saved at a version; `recordGateOut` in `core/gate/ui/http-gate-api.ts`.

What it does: `dockDoors(query?)`, `saveDockDoor(command)`, `assignDockDoor(command)`. The memory API keeps doors, enforces the one-vehicle rule and the in-use refusal, frees the door at gate-out, and gives `dockDoor` on its visits. The sample has the three demo doors and one vehicle that waits for a door.

**Acceptance tests**
- TC1 Given the HTTP client, when `dockDoors({ status: 'active' })` is called, then it asks `GET /v1/gate/dock-doors?status=active`.
- TC2 Given a save, when it is sent, then it posts to `/v1/gate/dock-doors` and a version conflict comes back as a failure body.
- TC3 Given an assign, when it is sent, then it posts to `/v1/gate/visits/{id}/dock-door`.
- TC4 Given a lost answer on an assign, when the call is made, then it throws so it can be sent again with the same id.
- TC5 Given the memory API, when a second vehicle is given an occupied door, then `dock_door_occupied` is returned.
- TC6 Given the memory API, when a door with a vehicle is saved inactive, then `dock_door_in_use` is returned.
- TC7 Given the memory API, when a gate-out is recorded, then the door is free.

**Out of scope:** drawing.
**Depends on:** GS24.
**Size:** about 220 lines with tests.
**Recorded defaults:** the memory API copies the server's rules. The files are shared with the stop and slot port tasks: those merge one at a time.

## GS32: Door master screen

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**Usual review.**

**Why.** A branch needs a place to list, add, rename and inactivate its doors.

**Goal:** A screen with the table of doors and a drawer to add or change one.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-door.ts`.
**Generator:** `screen`. Read `platform/ui/DESIGN.md` first; `@loomtiq/ui` only.
**Files:** `core/gate/ui/dock-door-screen.tsx` (new), `core/gate/ui/dock-door-table.tsx` (new), `core/gate/ui/dock-door-form-drawer.tsx` (new), `core/gate/ui/use-dock-doors.ts` (new), `core/gate/ui/dock-door-screen.stories.tsx` (new), `core/gate/ui/dock-door-screen.spec.ts` (new), `core/gate/ui/index.ts`, catalogue keys `gate.dockDoor.*` in `platform/i18n/src/en.ts`.
**Copy this:** `core/labelling/ui/printer-screen.tsx`, `printer-table.tsx`, `printer-form-drawer.tsx` and `use-printers.ts`.

Mockup: none draws the door master. The screen follows the base admin pattern of the printers screen, and the issue says so with a picture beside it.

What it does: a table (code, name, status, the vehicle on it, with "Edit"); "Add door" (needs `canSave`); a drawer with code, name and status; saving inactive is refused in words when the server says `dock_door_in_use` ("A vehicle is on this door"); a version conflict reloads and says so. A screen without `canSave` is read-only.

**Acceptance tests**
- TC1 Given three doors, one with a vehicle, when the table shows, then it has three rows and the vehicle on its door.
- TC2 Given "Add door" with a code and a name, when it is saved, then the memory API has the door and the table shows it.
- TC3 Given a code in use, when it is saved, then the drawer shows the code field's error.
- TC4 Given a door with a vehicle, when it is saved inactive, then the drawer says a vehicle is on it and the door stays active.
- TC5 Given `canSave` false, when the screen shows, then there is no "Add door" and no "Edit".
- TC6 Given a stale version, when it is saved, then the screen reloads the door and says it changed.
- TC7 Given a lost answer on a save, when the button is pressed again, then the same command id is sent.
- TC8 Given the keyboard only, when the table is reached, then each row action names its door and the status is read as text.
- TC9 Given the finished screen beside the printers screen, when they are compared, then the picture is on the issue.

**Out of scope:** the page and the menu; slots on a door.
**Depends on:** GS31.
**Size:** about 380 lines with tests.
**Recorded defaults:** no mockup exists, so the base admin pattern applies.

## GS33: Gate screen: the door of each vehicle, "waiting for a door", assign

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**Usual review.**

**Why.** `GRN-Gate` draws "Assign dock", with the free doors, and a vehicle "Waiting for dock". The guard gives a door at gate-in or later.

**Goal:** The gate-in form can pick a door; the on-site table shows each vehicle's door or "Waiting for a door" and lets the guard give or change it.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-door.ts` and `gate-dock-door-commands.ts`.
**Generator:** `screen`.
**Files:** `core/gate/ui/on-site-table.tsx`, `core/gate/ui/dock-door-select.tsx` (new), `core/gate/ui/gate-in-form.tsx`, `core/gate/ui/gate-screen.tsx`, `core/gate/ui/gate-screen.stories.tsx`, `core/gate/ui/on-site-door.spec.ts` (new), catalogue keys `gate.dock.*` in `platform/i18n/src/en.ts`.
**Copy this:** `core/gate/ui/gate-out-card.tsx` (a row action that sends one command and keeps its id on a lost answer).
**Order against other work:** after GP13, which changes `gate-screen.tsx`.

Mockup: `GRN-Gate` draws "Assign dock", "Dock 1 (free)", "Dock 3 (free 13:00)" and the chip "Waiting for dock". The "free 13:00" part comes from booked slots and is not drawn here: the list shows free doors only. The picture names it.

What it does:
- `GateScreen` takes `dockDoors` (active doors) and `canAssignDoor` (the key `gate.visit.edit`). Without `dockDoors`, the door parts are off with a reason line.
- The gate-in form has an optional "Dock" select that lists the free doors. The command carries `dockDoorId` when chosen.
- The on-site table has a "Dock" column: the door's code, or the chip "Waiting for a door". "Assign dock" (and "Change dock" for a vehicle with a door) opens a select of the free doors and sends `assign_dock_door`. The vehicle's own door is not offered as a change.
- `dock_door_occupied` says in words that the door was taken meanwhile and reloads the doors.

**Acceptance tests**
- TC1 Given a vehicle with no door, when the table shows, then its row shows "Waiting for a door" and "Assign dock".
- TC2 Given a vehicle on Dock 1, when the table shows, then its row shows "Dock 1" and "Change dock", and Dock 1 is not offered in its own select.
- TC3 Given doors 1 and 2 with a vehicle on door 1, when the select of a waiting vehicle opens, then it offers door 2 only.
- TC4 Given "Assign dock" with door 2, when it is sent, then the memory API has the vehicle on door 2 and the row shows it.
- TC5 Given an occupied door that the screen did not know, when it is assigned, then the screen says the door was taken and reloads.
- TC6 Given a gate-in with a door chosen, when it is sent, then the command carries `dockDoorId`; without a choice it does not.
- TC7 Given `canAssignDoor` false, when the table shows, then there is no "Assign dock" or "Change dock".
- TC8 Given an assign whose answer was lost, when the button is pressed again, then the same command id is sent.
- TC9 Given the keyboard only, when the dock column and its actions are reached, then "Waiting for a door" is read as text and each action names its vehicle.
- TC10 Given the finished screen beside `GRN-Gate`, when they are compared, then the side-by-side picture is on the issue.

**Out of scope:** the page loading the doors; the schedule.
**Depends on:** GS20, GS31.
**Size:** about 360 lines with tests.
**Recorded defaults:** the mockup's "free 13:00" is not drawn (it needs the slots).

## GS34: Web: the doors page, the door menu, the gate page's doors

Part of ADR-0025, amendment of 25 Dec 2026 (G5).

**RBP reads before merge.** It adds a menu item.

**Why.** The door master needs a route and a menu entry, and the gate page must load the doors for the screen.

**Goal:** A route `administration/gate-doors` under the key `gate.dock-door.view`, and the gate page loads the active doors and passes `canAssignDoor`.
**Module:** products/loomtiq/apps/web. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-door.ts`.
**Generator:** none.
**Files:** `products/loomtiq/apps/web/src/modules/gate-routes.ts` (new: `registry.ts` is at its line limit, so the new routes go in a file of their own), `products/loomtiq/apps/web/src/modules/registry.ts` (spread of the new list), `products/loomtiq/apps/web/src/modules/gate/dock-doors-page.tsx` (new), `products/loomtiq/apps/web/src/modules/gate/gate-page.tsx`, `products/loomtiq/apps/web/src/modules/gate/dock-doors-page.spec.tsx` (new), `products/loomtiq/apps/web/src/modules/registry.parity.spec.ts`, `platform/i18n/src/en.ts` (nav keys).
**Copy this:** `products/loomtiq/apps/web/src/modules/labelling-routes.ts` and `products/loomtiq/apps/web/src/modules/labelling/printer-page.tsx`.
**Order against other work:** after the stop task that edits `gate-page.tsx`.

What it does: one route (nav group `administration`, link `gate-doors`, title "Dock doors") under `gate.dock-door.view`, as the printers are; the page passes `canSave` from `gate.dock-door.save`; the gate page (still in the purchasing group) loads the active doors when the person holds `gate.dock-door.view` and passes `canAssignDoor` from `gate.visit.edit`.

**Acceptance tests**
- TC1 Given the supervisor's menu, when the navigation shows, then "Dock doors" is under administration and opens the page.
- TC2 Given the guard's menu (view only), when the page opens, then it is read-only.
- TC3 Given a person without the key, when the navigation shows, then the route is not in it and the page shows no access.
- TC4 Given the gate page for the guard, when it loads, then the doors load and the select offers the free ones.
- TC5 Given a failed read of the doors, when the gate page loads, then it loads and its door parts are off with their reason.
- TC6 Given `registry.parity.spec.ts`, when it runs, then the new route has its menu key registered in the catalogue.

**Out of scope:** the schedule card.
**Depends on:** GS21, GS30, GS32, GS33.
**Size:** about 250 lines with tests.
**Recorded defaults:** door master data goes under administration, as the printers do (G5: master data of the branch); the gate page stays in purchasing.

## GS35: Contract: the dock slot and the dock schedule

Part of ADR-0025, amendment of 25 Dec 2026 (G6, Q6).

**RBP reads before merge.** It is a contract.

**Why.** The slot, its commands and the schedule read are written once so that gate, the screens and the web page build against the same words.

**Goal:** The contract of the booked slot and of the dock schedule.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/gate-dock-slot.ts` (new), `core/contracts/src/gate-dock-slot-commands.ts` (new), `core/contracts/src/index.ts`, `core/contracts/tests/gate-dock-slot.spec.ts` (new).
**Copy this:** `core/contracts/src/purchasing-waiting-commands.ts` for the in-place change with `expectedVersion`, and `core/contracts/src/gate-visit.ts` for the read schemas.

What the files hold:
- `gate-dock-slot.ts`: `dockSlotLimits` (receipts per slot 10); `dockSlotStatuses` = `booked`, `cancelled`, `arrived`; `plainTime`, the text `HH:MM` on a 24-hour clock; `dockSlotSchema` (id, `dockDoor` `{ id, code, name }`, `slotDate` as a plain date, `startTime`, `endTime`, `expectedReceipts` 1 to 10 of `{ id, number }`, `status`, `version`, `bookedBy`, `bookedAt`); `dockScheduleQuerySchema` (`slotDate` required, `dockDoorId` optional); `dockScheduleSchema` = `{ slotDate, asOf` an instant or null`, doors: [{ dockDoor, vehicleOnDoor` `{ gateVisitId, vehicleRef, expectedReceipts, assignedAt }` or null`, slots: [{ slot, late, lateMinutes` an integer or null` }] }] }`; paths `/v1/gate/dock-slots`, `/v1/gate/dock-schedule`.
- `gate-dock-slot-commands.ts`: `bookDockSlotSchema` (envelope, `dockDoorId`, `slotDate`, `startTime`, `endTime`, `expectedReceiptIds` 1 to 10 without repeats; `endTime` after `startTime`); `changeDockSlotSchema` (the same fields, `dockSlotId`, `expectedVersion`); `cancelDockSlotSchema` (`dockSlotId`, `expectedVersion`); a result with `dockSlotId`, `status`, `version`; `dockSlotErrors`: `dock_slot_not_found`, `dock_slot_not_open`, `dock_slot_overlap`, `expected_receipt_has_open_slot`.

**Acceptance tests (unit)**
- TC1 Given a booking for one receipt and for ten, when each is parsed, then both parse; with none or eleven, it fails on `expectedReceiptIds`.
- TC2 Given `startTime` 09:00 and `endTime` 09:00 or 08:30, when it is parsed, then it fails on `endTime`; 09:00 to 09:30 parses.
- TC3 Given the times `9:00`, `24:00` and `09:60`, when each is parsed, then each fails.
- TC4 Given a change with no `expectedVersion`, when it is parsed, then it fails.
- TC5 Given a schedule with a door that has no vehicle and no slot, when it is parsed, then it parses.
- TC6 Given a schedule row with `late` true and `lateMinutes` null, when it is parsed, then it parses; with `late` false and a number, it fails.
- TC7 Given an unknown slot status, when it is parsed, then it fails.

**Out of scope:** code in gate.
**Depends on:** GS24.
**Size:** about 210 lines.
**Recorded defaults:**
- A slot window is a business date and two plain local times at the branch (Q6: the person who books sets both ends). It is a plan, and no instant is derived from it (rule 4). A window does not cross midnight.
- The schedule takes one date: the date the page asks for, taken from the branch's business date.
- A slot is `arrived` when its vehicle has been let in and `cancelled` when a person cancels; both are history.

## GS36: Schema, turn 3: the dock slot and its receipts

Part of ADR-0025, amendment of 25 Dec 2026 (G6).

**RBP reads before merge.** It is a schema change.

**Why.** A slot is a plan with one to ten expected receipts, a door and a window. The database keeps one open slot for an expected receipt. The overlap rule is checked by the command under a lock on the door row, so no extension is needed.

**Goal:** `gate_dock_slot` and `gate_dock_slot_expected_receipt` with row-level security.
**Module:** core/gate. **Schema journal:** turn 3: `0012_dock_slot` and `0013_dock_slot_row_level_security`, after `0011`.
**Contract:** merged first: `dockSlotStatuses` in `core/contracts/src/gate-dock-slot.ts`.
**Generator:** `migration`.
**Files:** `core/gate/infra/schema.ts`, `core/gate/infra/migrations/0012_dock_slot.sql`, `0013_dock_slot_row_level_security.sql`, `meta/_journal.json`, `meta/0012_snapshot.json`, `meta/0013_snapshot.json`, `core/gate/infra/dock-slot-repository.ts` (new: `insertDockSlot`, `findDockSlotById`, `findBookedSlotsOverlapping`, `findOpenSlotLinks`), `core/gate/tests/integration/gate-tables.integration.spec.ts`, `core/gate/tests/integration/dock-slot-tables.integration.spec.ts` (new).
**Copy this:** `gateVisit` with `gateVisitExpectedReceipt` in `core/gate/infra/schema.ts`.

Tables (each has `id`, standard columns, branch scope):
- `gate_dock_slot`: `dock_door_id` (composite foreign key to the door), `slot_date` (a plain date), `start_time` and `end_time` (text; checks on the `HH:MM` form and `end_time > start_time`), `status` (check: `booked`, `cancelled`, `arrived`), `booked_by_id`, `booked_by_name`, `arrived_visit_id` nullable (composite foreign key to the visit). A check: `arrived_visit_id` is set only when `status = 'arrived'`. Index on `(tenant_id, branch_id, slot_date, dock_door_id)`. Unique `(tenant_id, branch_id, id)`.
- `gate_dock_slot_expected_receipt`: `gate_dock_slot_id`, `expected_receipt_id` (checked id), `open` boolean default true. Unique `(tenant_id, gate_dock_slot_id, expected_receipt_id)`. Partial unique `gate_dock_slot_receipt_open_uidx` on `(tenant_id, expected_receipt_id)` where `open`: one open slot for an expected receipt. Composite foreign key to the slot.
- `schema.ts` exports the index name `OPEN_SLOT_FOR_RECEIPT_INDEX` for the commands that map a violation.

**Acceptance tests (integration)**
- TC1 Given an open slot for receipt A, when a second open slot naming A is inserted, then it is refused on `gate_dock_slot_receipt_open_uidx`.
- TC2 Given a slot link with `open` false, when another slot names A, then it is accepted.
- TC3 Given `end_time` before `start_time`, a time like `9:00`, or a status other than the three, when the row is inserted, then the database refuses it.
- TC4 Given `arrived_visit_id` on a `booked` slot, when the row is inserted, then the database refuses it.
- TC5 Given both tables, when the two-tenant isolation suite runs, then both pass.
- TC6 Given a door of another branch, when a slot names it, then the composite foreign key refuses the slot.
- TC7 Given the two migrations, when `pnpm db:migrate:check` and `pnpm db:rls:check` run, then both pass.

**Out of scope:** commands.
**Depends on:** GS25, GS35.
**Size:** about 230 lines, most of them migration and snapshot.
**Recorded defaults:** there is no overlap constraint in the database: two slots on a door overlap only if two commands run without the door lock, and every command that writes a slot takes it.

## GS37: Book a slot, and the slot keys

Part of ADR-0025, amendment of 25 Dec 2026 (G6, Q6).

**RBP reads before merge.** It adds permission keys.

**Why.** Receiving staff book a slot for the delivery one vehicle brings: a door and a time window. A door has one vehicle's slot at a time.

**Goal:** The command `book_dock_slot` under `gate.dock-slot.save`; the four slot keys are registered here.
**Module:** core/gate. **Schema journal:** none (uses turn 3).
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts` and `gate-dock-slot-commands.ts` (`bookDockSlotSchema`, `dockSlotErrors`).
**Generator:** `command`.
**Files:** `core/gate/domain/permissions.ts` (`gateDockSlotView`, `gateDockSlotSave`, `gateDockSlotEdit`, `gateDockSlotCancel`), `core/gate/application/book-dock-slot.ts` (new), `core/gate/application/dock-slot-checks.ts` (new: receipts, door, overlap), `core/gate/api/gate.controller.ts` (route `POST /v1/gate/dock-slots`), `core/gate/index.ts`, `core/gate/tests/permissions.spec.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/integration/book-dock-slot.integration.spec.ts` (new), `core/gate/README.md`, `core/gate/AGENTS.md`.
**Copy this:** `core/gate/application/gate-in.ts` for the receipt checks and the mapping of a unique violation, and `core/inventory/infra/material-request-repository.ts` for a row lock taken with `.for('update')`.

What it does:
- Keys (group `transaction`, menu `dock-slot`, label "Dock slots"): `gate.dock-slot.view`, `gate.dock-slot.save` "Book a dock slot", `gate.dock-slot.edit` "Change a dock slot", `gate.dock-slot.cancel` "Cancel a dock slot".
- At the active branch: each receipt is known, of the branch and `submitted` (as at gate-in); a receipt that is on site is refused with `expected_receipt_on_site`; the door is of the branch and active; the door row is locked with `lockDockDoor`; then the booked slots of that door and date are read, and a window that overlaps one is `dock_slot_overlap` (`start < other.end and end > other.start`; touching windows do not overlap). Then the slot and its links are inserted `booked` and open. A unique violation on the open-slot index is `expected_receipt_has_open_slot`.
- The slot is a plan: it does not stop the guard giving any door (G6).

**Acceptance tests (integration)**
- TC1 Given door 1 on a date, when 09:00 to 10:00 is booked for two receipts, then a slot `booked` exists with two open links, version 1 and an audit row.
- TC2 Given that slot, when 09:30 to 10:30 is booked on the same door and date, then `dock_slot_overlap` is returned and nothing is written.
- TC3 Given that slot, when 10:00 to 11:00 is booked, then it succeeds (touching windows).
- TC4 Given that slot, when 09:30 to 10:30 is booked on door 2, or on door 1 the next day, then it succeeds.
- TC5 Given two bookings of the same window on one door sent at the same time, when both run, then one succeeds and the other is `dock_slot_overlap` (the door lock serialises them).
- TC6 Given a receipt that has an open slot, when another slot names it, then `expected_receipt_has_open_slot` is returned.
- TC7 Given a receipt on site, a draft or voided one, and an unknown one, when each is booked, then the answers are `expected_receipt_on_site`, `expected_receipt_not_submitted` and `expected_receipt_not_found`.
- TC8 Given an inactive or unknown door, when a slot is booked, then `dock_door_inactive` or `dock_door_not_found` is returned.
- TC9 Given a principal with `gate.dock-slot.view` only, when the route is called, then it is refused.
- TC10 Given `supplierRoleKeys`, when it is read, then it holds none of the `gate.dock-slot.*` keys (a supplier does not book in this version).

**Out of scope:** change and cancel; the schedule; a supplier booking.
**Depends on:** GS36.
**Size:** about 370 lines with tests.
**Recorded defaults:**
- A slot in the past is not refused: receiving staff may record a booking late, and the schedule marks it late.
- An overlap on one door is checked against booked slots only. A vehicle on the door now does not block a booking (the plan and the yard may differ, G6). A cancelled slot's receipts can be booked again; the same command id sent twice makes one slot.

## GS38: Change and cancel a slot, read one slot, and a door in use by a slot

Part of ADR-0025, amendment of 25 Dec 2026 (G5, G6).

**Usual review.**

**Why.** A slot is changed in place with a version and the audit trail until its vehicle is let in; it can be cancelled; and a door with an open slot cannot be inactivated.

**Goal:** The commands `change_dock_slot` (`gate.dock-slot.edit`) and `cancel_dock_slot` (`gate.dock-slot.cancel`), the read of one slot, and the door in-use check counts open slots.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts` and `gate-dock-slot-commands.ts`.
**Generator:** `command`, twice, and `query`.
**Files:** `core/gate/application/change-dock-slot.ts` (new), `core/gate/application/cancel-dock-slot.ts` (new), `core/gate/application/read-dock-slot.ts` (new), `core/gate/application/dock-slot-checks.ts`, `core/gate/application/dock-door-in-use.ts`, `core/gate/infra/dock-slot-repository.ts`, `core/gate/api/gate.controller.ts` (routes `POST /v1/gate/dock-slots/:id/change`, `POST /v1/gate/dock-slots/:id/cancel`, `GET /v1/gate/dock-slots/:id`), `core/gate/index.ts`, `core/gate/tests/route-permissions.spec.ts`, `core/gate/tests/integration/change-dock-slot.integration.spec.ts` (new), `core/gate/tests/integration/dock-door-save.integration.spec.ts`, `core/gate/README.md`.
**Copy this:** `core/labelling/application/save-printer.ts` for a change at a version, and `core/gate/application/gate-in.ts` for the refusals.

What it does:
- Change: the slot must be `booked` (else `dock_slot_not_open`) at `expectedVersion` (a stale one is the usual version conflict). The door rows are locked in id order (the old door and the new one when it changes), the overlap check ignores the slot itself, and the receipts are replaced: links no longer named get `open` false, links named get `open` true (an existing row is reopened, a missing one inserted). Every update of a link is made in the same statement as a check that the slot is still `booked`. Version +1 and an audit row of the old and new values.
- Cancel: `booked` to `cancelled` at the version, its links `open` false (conditional on `booked` in the same statement), version +1.
- A slot with status `arrived` or `cancelled` is history: change and cancel are refused with `dock_slot_not_open`.
- `GET /v1/gate/dock-slots/:id` (`gate.dock-slot.view`) reads one slot with its receipt numbers; another branch's slot is "not found".
- The door in-use check of the door master now also counts a `booked` slot on the door, so inactivating such a door is `dock_door_in_use`.

**Acceptance tests (integration)**
- TC1 Given a booked slot, when its window moves to 10:00 to 11:00 at the version read, then the row changes in place, the version is 2 and the audit row shows the old and new window.
- TC2 Given the slot moved into the window of another slot on the same door, when it is changed, then `dock_slot_overlap` is returned; moved into its own old window partly, it succeeds.
- TC3 Given a stale version, when a change is sent, then the version conflict is returned and nothing changes.
- TC4 Given a slot with receipts A and B, when it is changed to A and C, then B's link is not open, C's is, and B can be booked on another slot.
- TC5 Given a change that names a receipt with an open slot elsewhere, when it is sent, then `expected_receipt_has_open_slot` is returned.
- TC6 Given a slot moved to another door, when it is changed, then both doors are locked and the new door's overlap rule applies.
- TC7 Given a cancelled slot or an arrived slot, when it is changed or cancelled, then `dock_slot_not_open` is returned.
- TC8 Given a cancel at the version, when it succeeds, then the slot is `cancelled`, its links are not open and its receipts can be booked again.
- TC9 Given a door with a booked slot, when the door is saved inactive, then `dock_door_in_use` is returned; after the slot is cancelled, it succeeds.
- TC10 Given a principal with `gate.dock-slot.save` only, when each route is called, then change and cancel are refused; with `edit` only, cancel is refused and change is not.
- TC11 Given a booking and an inactivation of the same door at the same moment, when both run, then one waits for the other and the result is consistent.
- TC12 Given a change that read the slot `booked` and a gate-in that marks it `arrived` first, when the change then writes its links, then no link of the arrived slot is reopened and the change returns `dock_slot_not_open`.
- TC13 Given a slot id of another branch, when it is read, then it is "not found".

**Out of scope:** closing the slot at gate-in; the schedule.
**Depends on:** GS37.
**Size:** about 390 lines with tests.
**Recorded defaults:** removed receipts are not deleted (rule 7): their link row stays with `open` false and the audit row names the change.

## GS39: Gate-in closes the slots of the receipts it brings

Part of ADR-0025, amendment of 25 Dec 2026 (G6).

**Usual review.** It changes gate-in, not the instants.

**Why.** A slot is changed in place until its vehicle is let in; from then on it is history (G6). Gate-in does not name a slot, so gate-in closes the slot of the receipts it brings. Without this, the open flag of a receipt would stay set and a later part of the same delivery could not be booked (the amendment of 25 Dec 2026 on deliveries in parts, R1).

**Goal:** A gate-in marks the booked slots that name its receipts `arrived`, with the visit, and frees the open flag of all their receipts.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts` (`dockSlotStatuses`).
**Generator:** none.
**Files:** `core/gate/application/gate-in.ts`, `core/gate/application/arrive-dock-slots.ts` (new), `core/gate/infra/dock-slot-repository.ts` (`markSlotsArrived`), `core/gate/tests/gate-in.spec.ts`, `core/gate/tests/integration/gate-in-slot.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `gateOutVoidedVisits` in `core/gate/application/voided-visits.ts` (a step of gate-in that returns audit rows).

What it does: after the visit is inserted, the booked slots with an open link to any receipt of the gate-in are updated in one statement (`status = 'arrived'`, `arrived_visit_id` = the visit, version +1, only `where status = 'booked'`) and their links are set `open` false, including receipts the vehicle did not bring. An audit row per slot. A gate-in that names no receipt with a slot changes nothing here.

**Acceptance tests (integration)**
- TC1 Given a booked slot for A and B, when A is gated in, then the slot is `arrived` with the visit's id, and both links are not open.
- TC2 Given that, when a new slot for B is booked, then it succeeds (the rest of the delivery comes later).
- TC3 Given a gate-in for receipt C that has no slot, when it is recorded, then no slot changes.
- TC4 Given a cancelled slot for A, when A is gated in, then the cancelled slot is not touched.
- TC5 Given a gate-in refused later in its transaction, when it fails, then the slot stays `booked`.
- TC6 Given a gate-in sent twice with the same command id, when the second arrives, then the slot is marked once and the replay writes nothing.
- TC7 Given the audit rows, when they are read, then the slot's row shows `booked` to `arrived`.

**Out of scope:** the screens; "late".
**Depends on:** GS29, GS38.
**Size:** about 230 lines with tests.
**Recorded defaults:**
- Closing the slots at gate-in is the tech lead's decision, not stated in G6, which says only that a slot is history once its vehicle is let in and does not say how gate-in finds the slot.
- One gate-in closes a slot even when the vehicle brings only some of its receipts: the slot is the plan for that vehicle.

## GS40: The dock schedule read, with "late"

Part of ADR-0025, amendment of 25 Dec 2026 (G6).

**Usual review.**

**Why.** `GRN-Inbound` draws today's dock schedule by door: a vehicle on the door, booked slots, and late arrivals. "Late" is worked out when the schedule is read and is not stored. The schedule leaves out a slot whose expected receipts are all voided.

**Goal:** `GET /v1/gate/dock-schedule` gives the doors of the branch for a date, each with the vehicle on it and its booked slots with `late`.
**Module:** core/gate. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts` (`dockScheduleSchema`).
**Generator:** `query`.
**Files:** `core/gate/application/read-dock-schedule.ts` (new), `core/gate/api/gate.module.ts` (option `branchClockOf`), `core/gate/api/deps.ts`, `core/gate/api/gate.controller.ts`, `core/gate/infra/dock-slot-repository.ts` (`findSlotsOfDate`), `core/gate/infra/visit-door-repository.ts` (`findVehiclesOnDoors`), `core/gate/index.ts`, `core/gate/tests/read-dock-schedule.spec.ts` (new), `core/gate/tests/integration/dock-schedule.integration.spec.ts` (new), `core/gate/README.md`.
**Copy this:** `core/gate/application/read-gate-visit.ts` (receipt numbers through one port call) and `businessDateFor` in `core/purchasing/application/arrival-window.ts` for an optional clock from the host.

What it does:
- `GateModuleOptions` gains `branchClockOf?: (branchId) => Promise<{ date: string; time: string }>`: the branch's date (`YYYY-MM-DD`) and local time (`HH:MM`) now. The read asks for it before it opens its transaction.
- The read takes the active branch's active doors in code order. For each: the vehicle on it now (current `gate_visit_door` row with its visit, receipts and assignment instant), and the `booked` slots of the date in time order.
- A slot whose every receipt is `voided` (one port call, `lookupExpectedReceipts`) is left out.
- `late` is true for a booked slot when its date is before the clock's date, or equal with `startTime` at or before the clock's time. `lateMinutes` is the whole minutes from the slot's start to the clock's now when the dates are equal, and null for an earlier date. `asOf` is the instant the clock was read.
- Without `branchClockOf`, `late` is false, `lateMinutes` null and `asOf` null for every slot.
- `gate.dock-slot.view` guards the route.

**Acceptance tests**
- TC1 (integration) Given doors 1 and 2, a vehicle on door 1 and a slot on door 2, when the schedule is read, then both doors are there with the vehicle and the slot in the right places.
- TC2 (integration) Given a slot at 09:00 and a clock of 10:05 on the same date, when the schedule is read, then `late` is true and `lateMinutes` is 65; at a clock of 08:59, `late` is false.
- TC3 (integration) Given a slot at 09:00 and a clock of 09:00, when it is read, then `late` is true with 0 minutes.
- TC4 (integration) Given a slot of yesterday still `booked`, when it is read, then `late` is true and `lateMinutes` null.
- TC5 (integration) Given a slot `arrived` or `cancelled`, when the schedule is read, then it is not in it.
- TC6 (integration) Given a slot whose two receipts are both voided, when it is read, then it is left out; with one voided, it stays.
- TC7 (integration) Given slots on another date or in a branch outside the caller's scope, when the schedule is read, then they are not listed.
- TC8 (integration) Given an inactive door, when the schedule is read, then it is not in it.
- TC9 (unit) Given no `branchClockOf`, when the schedule is read, then `late` is false everywhere and `asOf` is null.
- TC10 (integration) Given a slot let in (arrived) and its vehicle on door 2, when the schedule is read, then the vehicle shows on door 2 and the slot is gone.
- TC11 (integration) Given a principal without `gate.dock-slot.view`, when the route is called, then it is refused.

**Out of scope:** the clock's host function; the screen.
**Depends on:** GS39.
**Size:** about 340 lines with tests.
**Recorded defaults:**
- Gate does not know unloading (purchasing does not know doors, G5), so the read says "vehicle on the door".
- Late is about wall-clock times of one branch and ignores daylight-saving changes inside a slot's hours.
- A door is always listed even with nothing on it, so the schedule shows free doors.

## GS41: Host: the branch clock for the schedule, and the slot keys of the demo roles

Part of ADR-0025, amendment of 25 Dec 2026 (G6).

**RBP reads before merge.** It decides who may book and change slots.

**Why.** Gate has no time zone. The host knows the branch's zone and gives the schedule the branch's date and local time. The demo roles need the slot keys.

**Goal:** `GateModule` is registered with `branchClockOf`, and the demo roles hold the slot keys.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/business-date.ts` (`branchClockAtBranch`), `products/loomtiq/apps/api/src/business-date.spec.ts`, `products/loomtiq/apps/api/src/app.module.ts`, `products/loomtiq/apps/api/src/demo/seed-data.ts`, `products/loomtiq/apps/api/src/demo/seed.spec.ts`.
**Copy this:** `businessDateAtBranch` and `plainDateIn` in `products/loomtiq/apps/api/src/business-date.ts`.

What it does:
- `branchClockAtBranch(env, signedInAuth, now)` returns `async (branchId) => ({ date, time })`: the date as `plainDateIn` gives it and the time as `HH:MM` formatted in the branch's zone (UTC when the branch has none). It refuses outside a signed-in request, as `businessDateAtBranch` does.
- `app.module.ts`: `GateModule.register({ ...operations, ports: modulePorts.gate, branchClockOf })`.
- `receiving-clerk` gains the four slot keys; `gate-guard` and `gate-supervisor` gain `gate.dock-slot.view`.

**Acceptance tests**
- TC1 Given 2026-12-26T21:30Z and a branch in Dhaka (UTC+6), when the clock is read, then it is `2026-12-27` and `03:30`.
- TC2 Given a branch with no zone, when the clock is read, then it is the UTC date and time.
- TC3 Given no signed-in caller, when the clock is read, then it throws as the date function does.
- TC4 Given the seed, when the roles are read, then the clerk has `gate.dock-slot.view`, `.save`, `.edit` and `.cancel`, the guard and the supervisor have the view key only, and every key is registered.
- TC5 Given a second seed run, when it finishes, then nothing changes.
- TC6 Given the app module, when the host starts, then the gate routes still start (the existing host specs pass).
- TC7 Given `supplierRoleKeys`, when it is read, then it holds none of the slot keys.

**Out of scope:** demo slots (the demo books its own).
**Depends on:** GS30, GS40.
**Size:** about 120 lines with tests.
**Recorded defaults:** the clerk is the receiving staff of G6; a supervisor does not book slots in the demo unless given the clerk's role.

## GS42: Gate screen port: the slot and schedule calls

Part of ADR-0025, amendment of 25 Dec 2026 (G6).

**Usual review.**

**Why.** The schedule and the booking form need one port.

**Goal:** `GateApi` has the slot and schedule calls, implemented by the HTTP client and the memory API.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts` and `gate-dock-slot-commands.ts`.
**Generator:** none.
**Files:** `core/gate/ui/gate-api.ts`, `core/gate/ui/http-gate-api.ts`, `core/gate/ui/memory-gate-api.ts`, `core/gate/ui/gate-sample.ts`, `core/gate/ui/http-gate-api.spec.ts`, `core/gate/ui/memory-gate-api.spec.ts`, `core/gate/ui/index.ts`.
**Copy this:** `recordGateOut` in `core/gate/ui/http-gate-api.ts` and in `core/gate/ui/memory-gate-api.ts`.

What it does: `dockSchedule(query)`, `dockSlot(id)`, `bookDockSlot`, `changeDockSlot`, `cancelDockSlot`. The memory API keeps slots, enforces the overlap and the one-open-slot rules, closes a slot at gate-in, and works out `late` from a clock it is given (`MemoryGateApiOptions.clock`). The sample has one vehicle on door 1, one booked slot on door 2 and one late slot on door 3.

**Acceptance tests**
- TC1 Given the HTTP client, when `dockSchedule({ slotDate })` is called, then it asks `GET /v1/gate/dock-schedule?slotDate=…`.
- TC2 Given a booking, when it is sent, then it posts to `/v1/gate/dock-slots`; a refusal `dock_slot_overlap` comes back as a failure body.
- TC3 Given a lost answer on a booking, when the call is made, then it throws so it can be sent again with the same id.
- TC4 Given the memory API, when two slots overlap on one door, then the second is `dock_slot_overlap`.
- TC5 Given the memory API, when a gate-in names a receipt of a booked slot, then the slot leaves the schedule.
- TC6 Given the memory API with a clock of 10:05, when a slot at 09:00 is read, then it is `late` with 65 minutes.
- TC7 Given the sample, when the schedule is read, then it has the vehicle, the booked slot and the late slot.

**Out of scope:** drawing.
**Depends on:** GS35.
**Size:** about 200 lines with tests.
**Recorded defaults:** the memory API copies the server's rules. The files are shared with the stop and door port tasks: those merge one at a time.

## GS43: Dock schedule screen

Part of ADR-0025, amendment of 25 Dec 2026 (G5, G6).

**Usual review.**

**Why.** `GRN-Inbound` draws "Dock schedule — today": a grid with a row for each door and hour columns, with bars for what is on the door, what is booked and what is late.

**Goal:** A `DockSchedule` component for the inbound page: a row per door, hour columns, a bar for the vehicle on the door, for each booked slot and for a late slot.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts`.
**Generator:** `screen`. Read `platform/ui/DESIGN.md` first; `@loomtiq/ui` only. The component imports no purchasing code, so that the web page composes the two.
**Files:** `core/gate/ui/dock-schedule.tsx` (new), `core/gate/ui/dock-schedule-row.tsx` (new), `core/gate/ui/dock-schedule-bars.ts` (new: the position of a bar from its times), `core/gate/ui/use-dock-schedule.ts` (new), `core/gate/ui/dock-schedule.stories.tsx` (new), `core/gate/ui/dock-schedule.spec.ts` (new), `core/gate/ui/index.ts`, catalogue keys `gate.schedule.*` in `platform/i18n/src/en.ts`.
**Copy this:** `core/gate/ui/on-site-table.tsx` for rows, chips and the branch clock, and the refresh interval `WAITING_REFRESH_MS` of `core/gate/ui/gate-screen.tsx`.

Mockup: `GRN-Inbound` draws the card as a grid, a door per row and ten hour columns, with bars "Unloading", "Booked" and "Late arrival". The screen builds the same grid.

What it does:
- Props: `api`, `slotDate`, `canBook`, `onBook(door)`, `onOpenSlot(slot)`, `firstHour` (default 7, so the ten columns run 07:00 to 17:00) and `unloadingReceiptIds` (optional: the expected receipt ids that are being unloaded).
- A row per door: the door's code and name at the left; bars placed over the hour columns from `startTime` and `endTime`; a bar with the vehicle on the door runs from its `assignedAt` to now. A slot outside the ten hours is listed in a line after the grid, so none is hidden.
- The vehicle bar says "Unloading · TRK-4471 · PL-77134" when any of the vehicle's receipts is in `unloadingReceiptIds`, and "On the door · TRK-4471 · PL-77134" otherwise (gate does not know unloading). A slot bar says "Booked" with its receipts; a late slot bar says "Late 1 h" from `lateMinutes` ("Late" alone when null).
- It refreshes on load, after an action and on the interval while the tab is visible; the figures do not tick live. A door with nothing on it says "Free". A failed read shows an error state with "Try again" and never blocks the page.
- What still differs from the mockup: the word "Unloading" appears only when the page supplies `unloadingReceiptIds`; the hour window is the prop's, not the branch's working hours; "Late arrival" is worded "Late 1 h". The picture names these.

**Acceptance tests**
- TC1 Given a schedule with a vehicle on door 1, a booked slot on door 2 and a late slot on door 3, when the card shows, then the three rows show "On the door", "Booked" and "Late 1 h".
- TC2 Given `unloadingReceiptIds` that names a receipt of the vehicle on door 1, when the card shows, then its bar says "Unloading".
- TC3 Given a booked slot 09:00 to 10:30 and `firstHour` 7, when the grid is laid out, then its bar starts at the third column and spans one and a half columns.
- TC4 Given a slot at 18:00, when the card shows, then it is listed after the grid.
- TC5 Given a door with nothing, when the card shows, then it says "Free".
- TC6 Given `lateMinutes` null, when the card shows, then the chip says "Late".
- TC7 Given a click on a slot, when it is made, then `onOpenSlot` gets it; without `canBook` there is no "Book" on a door.
- TC8 Given a failed read, when "Try again" is pressed, then the card reads again.
- TC9 Given a hidden tab, when the interval passes, then nothing is asked until it is shown.
- TC10 Given the keyboard only, when a bar is focused, then its name says the door, the state in words and the vehicle or receipts, and no state is carried by colour alone.
- TC11 Given the finished card next to the dock schedule of `GRN-Inbound`, when they are compared, then the side-by-side picture is on the issue and the differences above are named on it.

**Out of scope:** the booking form; the page.
**Depends on:** GS42.
**Size:** about 390 lines with tests.
**Recorded defaults:** gate stays ignorant of unloading; the page that knows the purchasing board gives the receipts that are unloading, and without them the bar says "On the door" (G5: purchasing does not know doors, gate does not know unloading).

## GS44: Slot booking form

Part of ADR-0025, amendment of 25 Dec 2026 (G6, Q6).

**Usual review.**

**Why.** Receiving staff book, change and cancel a slot.

**Goal:** A drawer to book a slot (door, date, start, end, one to ten expected receipts), to change it at its version, and to cancel it.
**Module:** core/gate (`ui/`). **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts` and `gate-dock-slot-commands.ts`.
**Generator:** `screen`.
**Files:** `core/gate/ui/dock-slot-drawer.tsx` (new), `core/gate/ui/dock-slot-fields.tsx` (new), `core/gate/ui/dock-schedule.tsx`, `core/gate/ui/dock-slot-drawer.spec.ts` (new), `core/gate/ui/dock-schedule.stories.tsx`, catalogue keys `gate.slot.*` in `platform/i18n/src/en.ts`.
**Copy this:** `core/labelling/ui/printer-form-drawer.tsx` (a drawer that saves at a version and reloads on a conflict) and `core/gate/ui/gate-in-form.tsx` for the receipt picker.

Mockup: none draws a booking form. It follows the base admin pattern of the printers drawer, and the issue says so with a picture beside it.

What it does:
- Fields: door (active doors), date, start and end (`HH:MM`), expected receipts (the same choices as gate-in, up to ten), shown with the supplier.
- Messages: `dock_slot_overlap` names the door and says the window is taken; `expected_receipt_has_open_slot` names the receipt; a stale version reloads the slot and says it changed.
- An open slot has "Change" (key `gate.dock-slot.edit`) and "Cancel slot" (key `gate.dock-slot.cancel`), each shown only with its key; an arrived or cancelled slot opens read-only.
- Every send keeps its command id on a lost answer.

**Acceptance tests**
- TC1 Given a door, a date, 09:00 to 10:00 and two receipts, when "Book" is pressed, then the memory API has the slot and the schedule shows it.
- TC2 Given an end before the start, when "Book" is pressed, then the form shows the error on the end and sends nothing.
- TC3 Given an overlapping window, when "Book" is pressed, then the drawer says the window is taken on that door.
- TC4 Given a receipt with an open slot, when "Book" is pressed, then the drawer names it.
- TC5 Given a person with `edit` and not `cancel`, when an open slot opens, then "Change" shows and "Cancel slot" does not.
- TC6 Given a stale version, when "Change" is pressed, then the drawer reloads and says so.
- TC7 Given a booking whose answer was lost, when "Book" is pressed again, then the same command id is sent.
- TC8 Given an arrived slot, when it opens, then every field is read-only and no action shows.
- TC9 Given more than ten receipts picked, when the eleventh is added, then the form stops at ten and says so.
- TC10 Given the keyboard only, when the drawer is used, then every field has a label, errors are read as text and focus returns to the schedule on close.
- TC11 Given the finished drawer beside the printers drawer, when they are compared, then the picture is on the issue.

**Out of scope:** the page; a supplier booking.
**Depends on:** GS43.
**Size:** about 380 lines with tests.
**Recorded defaults:** the date defaults to the schedule's date; no default length of a slot (Q6: a default per door is later).

## GS45: Web: the dock schedule on the inbound page

Part of ADR-0025, amendment of 25 Dec 2026 (G5, G6).

**Usual review.**

**Why.** `GRN-Inbound` carries the dock schedule. The inbound page of the web app composes gate's component, because purchasing's screens never import gate, and it tells the schedule which receipts are being unloaded from the board it already reads.

**Goal:** The inbound page shows the dock schedule card for a person who holds `gate.dock-slot.view`, with booking for a person who holds `gate.dock-slot.save`, and gives the card the receipts that are unloading.
**Module:** products/loomtiq/apps/web. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-dock-slot.ts`.
**Generator:** none.
**Files:** `products/loomtiq/apps/web/src/modules/purchasing/inbound-page.tsx`, `products/loomtiq/apps/web/src/modules/purchasing/dock-schedule-card.tsx` (new), `products/loomtiq/apps/web/src/modules/purchasing/dock-schedule-card.spec.tsx` (new), `products/loomtiq/apps/web/src/modules/purchasing/inbound-page.spec.tsx`.
**Copy this:** `products/loomtiq/apps/web/src/modules/gate/gate-page.tsx` (it composes a gate component with data of the purchasing board) and `products/loomtiq/apps/web/src/modules/purchasing/inbound-page.tsx`.

What it does: a card under the tiles that renders `DockSchedule` for the branch's business date (the date the page already shows for the tiles); it loads the submitted expected receipts as choices for the drawer (the board read, as the gate page does); it passes `unloadingReceiptIds`, the expected receipt ids of the board rows whose stage is `unloading`, from the board read the page already holds; and it passes `canBook`, `canEdit` and `canCancel` from the person's keys. A person without `gate.dock-slot.view` sees no card and no request is made. No new route or menu item.

**Acceptance tests**
- TC1 Given the clerk's keys, when the page loads, then the card shows the schedule and "Book".
- TC2 Given the guard's keys (view only), when the page loads, then the card shows and there is no "Book".
- TC3 Given no slot key, when the page loads, then there is no card and no schedule request.
- TC4 Given the schedule read fails, when the page loads, then the board still loads and the card shows its error state.
- TC5 Given a booking made, when it succeeds, then the card shows the slot and the board is not reloaded.
- TC6 Given a board row in stage `unloading` whose receipt is on the vehicle on door 1, when the card shows, then that bar says "Unloading".
- TC7 Given the existing inbound page specs, when they run, then they pass.

**Out of scope:** a page of its own for the schedule; the tablet layout.
**Depends on:** GS41, GS44.
**Size:** about 250 lines with tests.
**Recorded defaults:** the card is part of the inbound page, as the mockup draws it, so there is no menu change.

## GS46: Handheld gate: Hold and Reject

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, Q7).

**Usual review.**

**Why.** `MOB-GatePass` draws "Reject", "Hold" and "Approve gate in". The pass check screen of the plan builds "Approve gate in" and turns the other two off. Q7: the handheld uses the same commands, once the web has them.

**Goal:** On the pass check screen, "Hold" records a held stop and "Reject" turns the vehicle away at once, each with a reason and a note.
**Module:** products/loomtiq/apps/mobile. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` and `gate-stop-commands.ts`.
**Generator:** none.
**Files:** `products/loomtiq/apps/mobile/src/gate/pass-check-screen.tsx` (from FA13), `products/loomtiq/apps/mobile/src/gate/stop-sheet.tsx` (new), `products/loomtiq/apps/mobile/src/gate/use-stop-commands.ts` (new), `products/loomtiq/apps/mobile/src/gate/use-stop-reasons.ts` (new), `products/loomtiq/apps/mobile/src/gate/stop-sheet.spec.tsx` (new), `products/loomtiq/apps/mobile/src/gate/pass-check-screen.spec.tsx` (from FA13), catalogue keys `floor.gate.stop.*`.
**Copy this:** `products/loomtiq/apps/mobile/src/receive/receive-pause.spec.tsx` and `products/loomtiq/apps/mobile/src/receive/receive-cards.tsx` for a reason sheet that sends one command, and `products/loomtiq/apps/mobile/src/commands/send-failure.ts` for the words of a refusal.

Mockup: `MOB-GatePass` draws the three buttons "Reject", "Hold" and "Approve gate in". It draws no reason sheet; the sheet follows the pause sheet of the receive screen, and the issue says so with a picture.

What it does:
- "Hold" and "Reject" open a sheet: reason (the server's list from `GET /v1/gate/stop-reasons`, shown with the pack's words) and a note (required when the reason says so). The handheld has no photo path yet, so a stop from the phone carries no photo; photos are added on the web.
- "Hold" sends `hold_vehicle` with the pass's vehicle, driver and receipt (the pass's one receipt) and needs `gate.stop.save`. "Reject" sends `turn_vehicle_away` and needs `gate.stop.edit`. A person without the key does not see the button.
- Each send keeps its command id on a lost answer. A refusal shows its words (`expected_receipt_held`: "This delivery is already held"). After a success the screen goes back to the list.
- The other disabled parts of the plan's screen (weighbridge, plate photo, RFID) stay turned off with their reasons.

**Acceptance tests**
- TC1 Given a pass, when "Hold" is chosen with `papers_missing`, then `hold_vehicle` is sent with the pass's vehicle and receipt and the screen leaves with a confirmation.
- TC2 Given the reason `other` and no note, when "Send" is pressed, then the sheet asks for a note and sends nothing.
- TC3 Given "Reject" with `not_expected`, when "Send" is pressed, then `turn_vehicle_away` is sent.
- TC4 Given a guard without `gate.stop.edit`, when the screen shows, then there is no "Reject" and "Hold" shows.
- TC5 Given a receipt that is already held, when "Hold" is sent, then the refusal says so in words.
- TC6 Given a hold whose answer was lost, when "Send" is pressed again, then the same command id is sent and there is one stop.
- TC7 Given a hold from the phone, when it is sent, then the command carries no photo ids.
- TC8 Given the reasons read fails, when the screen shows, then both buttons say the reasons could not be read and offer "Try again".
- TC9 Given weighbridge, plate photo and RFID, when the screen shows, then they are turned off with their reasons as before.
- TC10 Given a screen reader, when the sheet opens, then the reason list, the note and "Send" have names and a refusal is announced as text.
- TC11 Given the finished screen next to `MOB-GatePass`, when they are compared, then the side-by-side picture is on the issue.

**Out of scope:** letting a held vehicle in from the phone; a vehicle without a pass (it is held on the web, because the screen starts from a pass).
**Depends on:** GS8, GS12, GS17, FA13.
**Size:** about 370 lines with tests.
**Recorded defaults:** the handheld asks the server for the reasons and their words and does not read the pack. The handheld follows the web (Q7), so this task is tagged Mockup with the pass screens it builds on.

## GS47: Handheld gate: held vehicles, and let one in

Part of ADR-0025, amendment of 25 Dec 2026 (G1, G3, Q7).

**Usual review.**

**Why.** The guard and the person in charge need to see the vehicles held and, with `gate.stop.edit`, let one in or turn it away from the phone.

**Goal:** The pass list gets a "Held" tab with the vehicles held and the time held; a row opens the stop, with "Let in" (a gate-in that names the stop) and "Turn away".
**Module:** products/loomtiq/apps/mobile. **Schema journal:** none.
**Contract:** merged first, in `core/contracts/src/gate-stop.ts` and `gate-stop-commands.ts`.
**Generator:** none.
**Files:** `products/loomtiq/apps/mobile/src/gate/pass-list-screen.tsx` (from FA12), `products/loomtiq/apps/mobile/src/gate/held-list.tsx` (new), `products/loomtiq/apps/mobile/src/gate/held-stop-screen.tsx` (new), `products/loomtiq/apps/mobile/src/gate/use-held-stops.ts` (new), `products/loomtiq/apps/mobile/src/gate/use-gate-in.ts` (from FA13), `products/loomtiq/apps/mobile/src/gate/held-stop-screen.spec.tsx` (new), `products/loomtiq/apps/mobile/src/navigation/routes.ts`, `products/loomtiq/apps/mobile/src/navigation/built-routes.ts`, catalogue keys `floor.gate.held.*`.
**Copy this:** `products/loomtiq/apps/mobile/src/receive/delivery-picker.tsx` for a list that opens a record.
**Order against other work:** after the handheld Hold and Reject task; the plan's pass list says "a held vehicle (W4)" is out of its scope, and this task adds it.

Mockup: none draws a held list on the phone; the nearest is `MOB-GatePassList`, which the plan's pass list follows. The tab and the stop screen follow it, and the issue says so with a picture.

What it does:
- The "Held" tab lists the held stops of the branch with vehicle, receipts, reason words and the time held in hours and minutes as of the server's instant, newest first as the server sends them, refreshed on open, on pull and after each action.
- The stop screen shows reason and note. "Let in" (with `gate.stop.edit`) sends the gate-in with `gateStopId` and the stop's vehicle, driver and receipts, after the checks of the pass screen; "Turn away" (with `gate.stop.edit`) asks for a reason and sends `turn_held_vehicle_away`. A stop with no receipt shows "Let in on the web": the phone does not change receipts.
- A stop that was decided meanwhile says so and the list reloads.

**Acceptance tests**
- TC1 Given two held stops, when the tab opens, then it lists both, the newest first, with their held time.
- TC2 Given a stop held 70 minutes as of the server's instant, when the tab opens, then the row says "1 h 10 min".
- TC3 Given "Let in", when it is pressed, then the gate-in is sent with `gateStopId` and the stop leaves the tab.
- TC4 Given "Turn away" with a reason, when it is sent, then `turn_held_vehicle_away` is sent and the stop leaves the tab.
- TC5 Given a stop that someone turned away meanwhile, when "Let in" is pressed, then the screen says it was decided and the list reloads.
- TC6 Given a guard without `gate.stop.edit`, when a row opens, then it is read-only with no "Let in" or "Turn away".
- TC7 Given a gate-in whose answer was lost, when "Let in" is pressed again, then the same command id is sent and there is one visit.
- TC8 Given a person without `gate.stop.view`, when the list shows, then the tab is not there.
- TC9 Given a stop with no receipt, when its screen opens, then it shows "Let in on the web" and sends no gate-in.
- TC10 Given a screen reader, when the tab and a row are reached, then each row's name says the vehicle and its held time and the actions name the vehicle.
- TC11 Given the finished tab next to `MOB-GatePassList`, when they are compared, then the picture is on the issue.

**Out of scope:** holding from the phone; doors on the phone (not drawn on `MOB-GatePass`); alerts.
**Depends on:** GS12, GS46, FA12.
**Size:** about 330 lines with tests.
**Recorded defaults:** the phone's let-in carries the stop's receipts and no changes to them: changing the receipts (Q3) is done on the web page.

## Notes for the tech lead
**Decisions the record does not state (for the tech lead)**
- Tags: G1 to G5 and G6 with the dock schedule are Phase 1, as W4 tags them, built in the order G1 to G5 first, then G6 (GS35 to GS45). Only the handheld tasks (GS46, GS47) are Mockup, because Q7 says the handheld follows the web and the pass screens they build on (FA12, FA13) are Mockup. No Phase 1 task depends on a Mockup task.
- Stop reasons: one pack topic `gate/stop-reasons` for hold and turn away, with a `noteRequired` flag on the entry instead of the literal code `other` (rule 8); apparel and paints both get the five codes (the record names apparel only).
- Three commands for the stop (`hold_vehicle`, `turn_vehicle_away`, `turn_held_vehicle_away`) because a command has one key and G3 gives hold and turn away different keys. Letting in is gate-in with `gateStopId`: it needs `gate.visit.save` and, inside the command, `gate.stop.edit`, refused with the words `gate_stop_edit_required`. A replay of a let-in with the same command id is not checked again for the second key (the platform returns the stored result first).
- A held stop turned away has its own `reason_code` and note on the decision (G3: turning away needs a reason code); the stop keeps its hold reason. Turning away at once for a receipt that has a held stop is refused with `expected_receipt_held`.
- The stop's receipts, the slot's receipts and the door of a visit are rows with an `open` or `on_door` flag that carries the partial unique index and is cleared at the decision, the cancel, the arrival and the gate-out, as `on_site` is today. One stop becomes one visit: a unique index on `gate_visit.gate_stop_id`.
- The race of a hold against a plain gate-in of the same receipt cannot be tied by an index (two tables). A stale held stop is then turned away by the person in charge; the README says so.
- Gate-in closes the booked slots of the receipts it brings (status `arrived`, flag cleared, also for receipts the vehicle did not bring). G6 says a slot is history once its vehicle is let in but not how gate-in finds the slot. This is the tech lead's decision, taken here so that a later part of a delivery in parts can be booked (R1). The change of a slot and this closing are made safe against each other by status-conditional updates.
- A slot window is a business date and two plain local times; "late" is decided in the read from a branch clock the host gives (`branchClockOf`), so no instant is derived from a date (rule 4). Windows do not cross midnight; daylight-saving shifts inside a slot are ignored. Booking is allowed for a past date, and for a receipt only while it is not on site.
- The held time is a figure of the server (`heldSeconds` with `asOf`) from an injected clock that defaults to the system clock.
- Purchasing gets the newest stop through a second function beside `findGateArrivals`, in the same ports object: the record says "the port that already tells it about visits", but that port returns a visit and a turned-away receipt has none. A third function, `findGateVisitsOfReceipts` (GS15), gives every visit of a receipt, oldest first, for a delivery received in parts; the purchasing side that uses it is another lane's task. All new port and option members are optional with a defined absent case, so no core task breaks the host's typecheck.
- After confirm, the receiving screen reads the waiting status once more only for `heldStop` (the recorded charge row is append-only and is not changed). A failed read drops the held line only.
- The dock schedule is the grid of the mockup. It says "Unloading" only when the web page names the receipts that are unloading (from the purchasing board it already reads); otherwise "On the door". The hour window is a prop, default 07:00 to 17:00, and "Late arrival" is worded "Late 1 h".
- The handheld stop carries a reason and a note and no photo: the handheld has no photo path yet.
- The door master is under administration (as the printers), the gate page stays in purchasing.
- Demo: a new role `gate-supervisor` (nobody holds `gate.stop.edit` today); the clerk gets the slot keys; the guard gets view-only keys for stops, doors and the schedule. Three demo doors.
- The pack topic list of the host is its own small task (GS4), so that the pack data cannot land before the host knows the topic.
- Door in-use check is a gate function, not the where-used registry (that serves `executeWrite`, gate uses `executeCommand`). Every writer of a door, a slot or a door assignment takes the door row lock first; a change of door locks both in id order.
- Screen tasks edit `platform/i18n/src/en.ts`, and contract tasks edit `core/contracts/src/index.ts`: both are hot files, so those tasks merge one at a time.

**Existing plan tasks that must change, and how**
- `waiting.md` W4: replace the outline by these tasks (GS1 to GS47). The tag stays Phase 1; the handheld part is Mockup.
- FA12 (lane E): "Out of scope: a held vehicle (W4)" becomes "The Held tab is GS47"; FA12 is built before GS47.
- FA13 (lane E): AC5 turns "Hold" and "Reject" off with their reasons; GS46 replaces that line, so AC5 keeps only the weighbridge, the plate photo and RFID. Its out of scope line "Hold and turn away (W4)" points to GS46.
- GP1 (lane B): "Out of scope: Holding or turning away (W4)" stays true; nothing changes.
- GP4 (lane B, `core/gate`): it edits `application/ports.ts`, `api/gate.controller.ts` and `domain/name.ts`, as GS7, GS8, GS9, GS10, GS12, GS26, GS28, GS37, GS38 and GS40 do. One at a time, keeping both sides' additions.
- GP5 (lane B, host `src/modules/ports.ts`): it is changed by #1517, #1518 and #1557, one at a time; GS17 edits the same file. Order: #1517, #1518, #1557, then GP5, then GS17, each task keeping the others' additions.
- GP12 and GP13 (lane B) edit `gate-screen.tsx` and `gate-page.tsx`, as GS19, GS20, GS21, GS33 and GS34 do: order those after GP12 and GP13.
- RC4 to RC10 and RC12 (receiving and inbound board) edit the files of GS22 and GS23 (`waiting-panel.tsx`, `inbound-cells.tsx`, `memory-purchasing-read-api.ts`): order GS22 and GS23 after whichever of them is open.
- `seed-data.ts` and `seed.spec.ts` are edited by GS30 and GS41: GS41 follows GS30.
- `gate-api.ts`, `gate-sample.ts` and the two clients are edited by GS18, GS31 and GS42, and `gate-in-form.tsx` by GS19, GS20 and GS33: merge in the order of the numbers.
- `design/mockup-flows-plan.md`: the rows P03, P04, GRN-Inbound, GRN-Gate, GRN-Receiving and MOB-GatePass name W4; they name the GS tasks once these are opened.
- `design/purchasing-design.md` and the gate README: the glossary, the keys list and the troubleshooting table gain the stop, the door and the slot (each task does its own part of the gate README).
- The purchasing task that uses `findGateVisitsOfReceipts` (another lane) must say so in its own issue.

**Migration turns of `core/gate` (after `0007_policy_id_list_subselect`)**
- Turn 1, GS6: `0008_gate_stop`, `0009_gate_stop_row_level_security` (the stop, its receipts, its photos, `gate_visit.gate_stop_id`).
- Turn 2, GS25: `0010_dock_door_and_visit_door`, `0011_dock_door_and_visit_door_row_level_security` (the door, the door of a visit).
- Turn 3, GS36: `0012_dock_slot`, `0013_dock_slot_row_level_security` (the slot and its receipts).

**Not turned into a task, and why**
- Voiding a wrong stop (Q8) and a limit on how long a vehicle is held (Q2): the record says none in this version.
- A supplier booking its own slot, telling the supplier of a hold (G4, alerts), doors for outbound loading (ADR-0030), gate-out only after unloading, weighbridge and number-plate checks: named as not in the amendment.
- A slot-aware "free from 13:00" in the door select: it needs a free-from time the record does not decide.
- A stop for a vehicle without a pass on the handheld: the handheld screen starts from a pass; such a vehicle is held on the web.

**Conflicts between the record and the code**
- "The port that already tells it about visits" (G4): it cannot carry a stop with no visit; a sibling function is used (GS14).
- G3 gives let-in the key `gate.stop.edit`, but the gate-in route holds `gate.visit.save`: the command checks the second key itself (GS10).
- G6 says a slot is history once its vehicle is let in, and gate-in names no slot: gate-in must close the slots of its receipts (GS39).
- `findGateArrivals` returns the newest visit only, which a delivery received in parts (R1, R8) cannot use for an earlier part: GS15 adds a function that returns every visit.
