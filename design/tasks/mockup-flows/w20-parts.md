# W20 and W22: A delivery received in parts, and prices on the supplier portal

Tasks for ADR-0025, amendment of 25 Dec 2026 (R1 to R9), and ADR-0031, amendment of 26 Dec 2026, accepted 26 Dec 2026. They replace the outline of W20 and W22 in [waiting.md](waiting.md). Each task is opened as one issue, with the task id in its title; the issue is the plan. The rules for every task are in [the mockup flows plan](../../mockup-flows-plan.md).

Review marks: **U** = Usual review. **R** = RBP reads before merge. **I** = Independent review, and RBP reads before merge.

Merge order is the order of the table; RP31 comes before RP32 and RP33. A UI task may start once the contracts it uses are merged. Purchasing has one schema change at a time: RC2, RC8 (plan), then RP4 (turn 1), then RP5 (turn 2). #1553 is merged. RP2 and RP4 merge back to back, and RP12, RP13 and RP14 in one window: nothing is deployed between RP2 and RP14, because the contract and the confirm accept `keep_open` before every check of R2 is in place.

The gate lane's task that adds `findGateVisitsOfReceipts` in `core/gate` (the W4 set) is not in this file. RP26 and RP27 wait for it.

| Id | Title | Module | Tag | Depends on | Review | Size |
| --- | --- | --- | --- | --- | --- | --- |
| RP1 | Matches on a stage and on a decision tolerate a value they do not know yet | core/purchasing | Phase 1 | nothing in this plan | U | ~150 |
| RP2 | Contract: `keep_open`, the stage `part_received` and what is still expected on the reads | core/contracts | Phase 1 | RP1 | R | ~220 |
| RP3 | Contract: the command that closes what is still expected, and the reasons it takes | core/contracts | Phase 1 | - | R | ~170 |
| RP4 | Schema turn 1: the decision check takes `keep_open`, the document index covers `received`, and the rows that close a rest | core/purchasing | Phase 1 | RP2, RP3, RC2, RC8 | R | ~400 |
| RP5 | Schema turn 2: the projection of each expected receipt line | core/purchasing | Phase 1 | RP4 | R | ~260 |
| RP6 | Domain: what is still expected after each part and each closing | core/purchasing | Phase 1 | - | I | ~190 |
| RP7 | Domain: tolerance of a part and of a closed rest (R6) | core/purchasing | Phase 1 | RP6 | I | ~220 |
| RP8 | The closing rows: repository | core/purchasing | Phase 1 | RP4 | U | ~110 |
| RP9 | The projection: repository and the facts it is rebuilt from | core/purchasing | Phase 1 | RP5 | U | ~280 |
| RP10 | Recompute what is still expected, and the status of the expected receipt | core/purchasing | Phase 1 | RP8, RP9, RP4 | I | ~330 |
| RP11 | Packing lists count the rest of a part-received delivery as declared | core/purchasing | Phase 1 | RP10 | I | ~200 |
| RP12 | Confirm writes the projection and sets `received` in its own transaction | core/purchasing | Phase 1 | RP10, RP2, RP4 | I | ~230 |
| RP13 | A new draft is compared with what is still expected | core/purchasing | Phase 1 | RP12, RP2, RC2 | I | ~280 |
| RP14 | Confirm: `keep_open` and the tolerance of R6 | core/purchasing | Phase 1 | RP7, RP13 | I | ~280 |
| RP15 | A declared package is received once, and the packages still expected | core/purchasing | Phase 1 | RP12 | I | ~170 |
| RP16 | Pack topic for the reasons of a closed rest: schema, port, read and route | core/purchasing | Phase 1 | RP3 | R | ~250 |
| RP17 | Pack data: the reasons for a closed rest, apparel and paints | packs/industry | Phase 1 | RP16 | U | ~80 |
| RP18 | Host: load the pack topic for closing reasons | products/loomtiq/apps/api | Phase 1 | RP16, RP17 | U | ~120 |
| RP19 | Rules for closing a rest: match, reason, tolerance and second person | core/purchasing | Phase 1 | RP7, RP8, RP10, RP16 | I | ~320 |
| RP20 | The command that closes a rest | core/purchasing | Phase 1 | RP19, RP3 | I | ~300 |
| RP21 | Route to close a rest | core/purchasing | Phase 1 | RP20 | R | ~140 |
| RP22 | The inbound stage `part_received` | core/purchasing | Phase 1 | RP10, RP2 | U | ~280 |
| RP23 | Arrival figures count the packages of a part-received delivery | core/purchasing | Phase 1 | RP22, RP15 | U | ~150 |
| RP24 | The board shows what is still expected, and since when | core/purchasing | Phase 1 | RP22, RP15, RP2 | U | ~240 |
| RP25 | Reads: the lines of an expected receipt show what is still expected, and a goods receipt judges its lines by the new rule | core/purchasing | Phase 1 | RP10, RP7, RP2 | U | ~250 |
| RP26 | Each goods receipt is matched to its own gate visit, and dock to stock uses it | core/purchasing | Phase 1 | the gate task that adds findGateVisitsOfReceipts (W4 set) | U | ~300 |
| RP27 | Host: wire the gate's read of every visit to purchasing | products/loomtiq/apps/api | Phase 1 | RP26, the gate task that adds findGateVisitsOfReceipts (W4 set) | U | ~40 |
| RP28 | The waiting charge of a later visit (R8) | core/purchasing | Phase 1 | RP26 | I | ~260 |
| RP29 | The waiting status of a later visit | core/purchasing | Phase 1 | RP28 | I | ~200 |
| RP30 | Screens' API clients, error words and the body of a closing | core/purchasing (ui) | Phase 1 | RP21, RP25, RP16 | U | ~380 |
| RP31 | Receiving page: the next part starts from what is still expected, and the screen judges a line by the new rule | core/purchasing (ui) | Phase 1 | RP30, RP25, RP7 | U | ~300 |
| RP32 | Review screen: the decision "Keep open" on a short row | core/purchasing (ui) | Phase 1 | RP30, RP31, RP2, RC3 | U | ~280 |
| RP33 | Review screen: turn on the "Partial GRN" tile | core/purchasing (ui) | Phase 1 | RP32, RC3 | U | ~260 |
| RP34 | Inbound board: the stage "Part received" and what is still expected | core/purchasing (ui) | Phase 1 | RP30, RP24, RP22 | U | ~300 |
| RP35 | Dialog: close what is still expected | core/purchasing (ui) | Phase 1 | RP30 | U | ~260 |
| RP36 | Web: the board actions and the reasons for closing a rest | products/loomtiq/apps/web | Phase 1 | RP34, RP35, RP31, RP21, RP18 | U | ~130 |
| RP37 | Web gate page: a returning vehicle for a part-received delivery | products/loomtiq/apps/web | Phase 1 | RP22 | U | ~60 |
| SP1 | Contract: the price of a line of a supplier's order | core/contracts | Mockup | GP8 | R | ~50 |
| SP2 | A supplier reads the price of its own order lines | core/purchasing | Mockup | GP9, SP1 | I | ~150 |
| SP3 | Supplier order page: the price column | core/purchasing (ui) | Mockup | GP10, SP2 | U | ~160 |

How the tasks cover R1 to R9: R1 RP10, RP12, RP13; R2 RP2, RP13, RP14, RP32, RP33; R3 RP4, RP5, RP9, RP10, RP12, RP13, RP15; R4 RP2, RP4, RP10, RP22, RP24; R5 RP3, RP4, RP8, RP16 to RP21, RP35, RP36; R6 RP7, RP14, RP19, RP25, RP31; R7 dock to stock per goods receipt RP26 and RP27 (on time and in full: no task, see the notes); R8 RP28, RP29; R9 RP13, RP15, RP28; W22 SP1 to SP3. Q7 has no task (see the notes).

## RP1: Matches on a stage and on a decision tolerate a value they do not know yet
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.** No behaviour changes for any value that exists today.

**Why.** The amendment adds one inbound stage (`part_received`) and one decision on a shortage (`keep_open`). Some code lists every value of a contract list: a record keyed by stage with `satisfies Record<…>`, a `switch` over a stage with no default, a catalogue key built as `purchasing.stage.${stage}` and typed as a message key. When the contract gets the new value, those places stop compiling, and a contract change could not merge alone. This task makes them tolerant first, so the contract task that follows merges on its own.

**Goal:** Every place in `core/purchasing` that matches on `InboundStage` or on a discrepancy decision has a defined answer for a value it does not know, the catalogue has the word for the new stage, and nothing changes for the values that exist.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none. The values are added by the contract task that follows this one.
**Generator:** none.
**Files:** `core/purchasing/ui/stage-chip.tsx` (the tones record and the word key), `core/purchasing/ui/inbound-filters.tsx` (the stage option label), `core/purchasing/ui/receiving-draft.ts` (`applyDraft`: a read discrepancy's decision into screen state), `core/purchasing/ui/memory-receiving-helpers.ts` and `core/purchasing/ui/memory-purchasing-api.ts` (the same mapping in memory), `core/purchasing/ui/receiving-line-cells.tsx` (`dispositionWords`), `core/purchasing/application/read-arrival-packages.ts` (`figureOf`), `core/purchasing/infra/read-stage-queries.ts` (`stageCondition`), `platform/i18n/src/en.ts` (the key `purchasing.stage.part_received`: "Part received"), their specs, `core/purchasing/README.md` (one line under troubleshooting). `ui/inbound-tabs.ts` and `infra/read-queries.ts` need no change: they build their lists from the contract list. The mobile app and the web overview use only the literals `unloading` and `in_review`.
**Copy this:** `StageChip` in `core/purchasing/ui/stage-chip.tsx`: it already takes a plain `string` and shows an unknown stage as its key. Give the other matching functions a plain `string` parameter in the same way, so that no cast is needed (R14).

**Acceptance tests (unit and integration)**
- TC1 Given the function that picks a chip for a stage word, which takes a plain string, when it is called with `part_received`, a word its tones table does not hold, then it shows the key as text and does not throw.
- TC2 Given the arrival figures, when `figureOf` is called with a stage word it does not know, then it answers none and the packages are counted in no figure.
- TC3 Given a board read for a stage word that `stageCondition` does not know, when the read runs, then it returns no rows: the condition is an explicit false, not `undefined`, because drizzle drops an `undefined` condition and `or(…)` over the stages would match every row.
- TC4 Given a read goods receipt whose discrepancy has a decision the screen has no word for, when the screen state is built and the line is drawn, then the line shows the decision's key as text.
- TC5 Given the state built in TC4, when the draft is built from it for saving, then the same decision is sent back unchanged.
- TC6 Given the catalogue, when the Stage filter label of each stage in the contract list is looked up, then each resolves to a word, including `purchasing.stage.part_received`.

**Checks to run (not cases)**
- In a scratch edit that is not committed, add `'part_received'` to `inboundStages` and `'keep_open'` to the decision enum of `discrepancyShape` in `core/contracts/src`; `pnpm typecheck:local` passes for `core/purchasing`, the web app, the mobile app and the API; revert the scratch edit. A file this run reports gets the two rules of the task and is listed in the pull request.

**Out of scope:** Any new tone, tab, tab text or behaviour for the new values (later tasks). Any edit of `core/contracts`.
**Depends on:** nothing in this plan.
**Size:** about 150 lines.
**Recorded defaults:** An unknown stage is matched by no filter and counted in no figure. An unknown decision is shown as its key and sent back as it was. Until the stage task and the board task merge, the Active and Next 7 days tabs ask the server for `part_received` as soon as the contract has it; the server answers no rows for it, so the tabs show what they showed before. The catalogue key is added here, before its stage exists, so that the contract task does not break the typed key of the filter.

## RP2: Contract: `keep_open`, the stage `part_received` and what is still expected on the reads
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**RBP reads before merge.** Every contract.

**Why.** R2: a `short` discrepancy gets a fifth decision, `keep_open`, offered for `short` only and only on a goods receipt that has an expected receipt. R4: the inbound stages gain `part_received` between `in_review` and `confirmed`. R3 and R5: the expected receipt's lines show what is declared and what is still expected, and the board shows how much is still expected and since when. Nothing of the server, the screens or the database can use any of it until the contract says so.

**Goal:** The draft and the reads carry `keep_open`, the new stage and the quantities, with the refusals the server will use, and the lists that the database check and the screens build from stay as they are.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/purchasing-goods-receipt-read.ts` (new `keepOpenDisposition`, new `discrepancyDecisions`, `discrepancyShape.disposition`), `core/contracts/src/purchasing-commands.ts` (`discrepancyInput` and `saveGoodsReceiptDraftSchema` refinements, `purchasingCommandErrors`), `core/contracts/src/purchasing-read.ts` (`inboundStages`, `inboundBoardRowSchema`, `expectedReceiptLineSchema`, new `lineProgressSchema`), `core/contracts/src/index.ts` (exports), `core/contracts/tests/purchasing-goods-receipt.spec.ts`, `core/contracts/tests/purchasing.spec.ts`.
**Copy this:** `unpostedCannotBeAccepted` and the refinement of `discrepancyInput` in `purchasing-commands.ts`; `arrivedAt` and `reviewStartedAt` in `inboundBoardRowSchema` (fields added later, optional).

**Acceptance tests (unit)**
- TC1 Given a `short` discrepancy with the decision `keep_open`, when a draft is parsed, then it parses.
- TC2 Given a discrepancy of kind `excess`, `damaged` or `wrong_item` with the decision `keep_open`, when it is parsed, then it is refused naming `disposition` with the message of `keepOpenOnlyForShort`.
- TC3 Given a draft with `expectedReceiptId` null and a `keep_open` discrepancy, when it is parsed, then it is refused naming `expectedReceiptId` with the message of `keepOpenNeedsExpectedReceipt`.
- TC4 Given a `keep_open` discrepancy of quantity zero, when it is parsed, then it is refused naming the quantity (a discrepancy quantity is positive).
- TC5 Given a draft payload written before this change (no `keep_open`), when it is parsed, then the parsed object is equal to what it was, so a retry keeps its fingerprint (rule 11).
- TC6 Given the exports, when `discrepancyDispositions` and `discrepancyDecisions` are read, then the first is `accept, return, claim, inspect` and the second is those four followed by `keep_open`.
- TC7 Given a goods receipt read whose line has a `keep_open` discrepancy, when it is parsed, then it parses.
- TC8 Given the error table, when it is read, then `keepOpenBeyondShortage` (`keep_open_beyond_shortage`) and `nothingStillExpected` (`nothing_still_expected`) each have a code and a message.
- TC9 Given `inboundStages`, when it is read, then it is `expected, unloading, in_review, part_received, confirmed`, in that order.
- TC10 Given a board query with `stage=part_received` and one with `stages=in_review,part_received`, when each is parsed, then both parse.
- TC11 Given a board row from before this change (none of the new fields), when it is parsed, then `stillExpectedLineCount` is 0, `stillExpectedPackageCount` is 0 and `stillExpectedSince` is null.
- TC12 Given a board row with `stillExpectedSince: '2026-12-14'`, when it is parsed, then it parses; given an instant such as `'2026-12-14T10:00:00Z'`, then it is refused: the field is a business date (rule 4).
- TC13 Given an expected receipt line read with `progress` holding `declared` and `stillExpected` (each a quantity with its unit), when it is parsed, then it parses; given a line with no `progress`, then `progress` is null.

**Checks to run (not cases):** `pnpm typecheck:local` and `pnpm db:migrate:check` pass.

**Out of scope:** Server behaviour, the database check, screens. A change to `discrepancyDispositions`: the database check and the screens' lists are built from it. The supplier portal, which does not show "part received" (ADR-0031 D6): `supplierPortalShipmentSchema` is not changed.
**Depends on:** RP1.
**Size:** about 220 lines.
**Recorded defaults:** The new decision is a new list, not a new member of `discrepancyDispositions`, so that the CHECK built from that list does not drift from the migrations (`db:migrate:check`) when this task merges. The step this leaves: after this task and before the first schema turn, the API accepts a `keep_open` draft and the insert would fail on the old CHECK. The first schema turn therefore merges right after this task, and nothing is deployed between this task and the confirm tasks (the projection, the draft and the tolerance tasks); deploys are parked. `progress` carries `declared` and `stillExpected` only: the received and closed quantities have no reader. `stillExpectedSince` is the business date (`confirmed_on`) of the first part that left something open. Every new field is optional or has a default, so an older server's answer still parses. `keepOpenBeyondShortage` and `nothingStillExpected` are added here because several server tasks and the screens refuse with them: an error table is one contract.

## RP3: Contract: the command that closes what is still expected, and the reasons it takes
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**RBP reads before merge.** Every contract.

**Why.** R5: one command closes what is still expected on an expected receipt: for each line the quantity, a decision (`accept` or `claim`) and a reason code. It is a record of its own and edits no goods receipt.

**Goal:** The input, result, path, reasons read and refusals of the command that closes a rest exist in the contract.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/purchasing-close-rest.ts` (new: input, result, `closeRestDecisions`, the reasons read schema, the refusals `restDoesNotMatch` and `restReasonUnknown`), `core/contracts/src/purchasing-commands.ts` (one path in `purchasingCommandPaths`), `core/contracts/src/index.ts`, `core/contracts/tests/purchasing-close-rest.spec.ts` (new).
**Copy this:** `core/contracts/src/purchasing-waiting-commands.ts` for a small command file, and `voidExpectedReceiptSchema` for the version and reason fields.

**Acceptance tests (unit)**
- TC1 Given a command with an expected receipt id, its version and one line (expected receipt line id, quantity, decision `claim`, reason code), when it is parsed, then it parses.
- TC2 Given a decision other than `accept` or `claim` (`return`, `inspect`, `keep_open`), when it is parsed, then it is refused naming `lines.0.decision`.
- TC3 Given no lines, or the same expected receipt line twice, or a quantity of zero, when it is parsed, then it is refused naming `lines`, or `lines.0.quantity`.
- TC4 Given a reason code longer than 40 characters or empty, when it is parsed, then it is refused naming `lines.0.reasonCode`.
- TC5 Given a note longer than 500 characters, when it is parsed, then it is refused; given null, then it parses.
- TC6 Given the path table, when it is read, then `closeExpectedReceiptRest` is `/v1/purchasing/expected-receipts/{expectedReceiptId}/close-rest` and `restClosureReasons` is `/v1/purchasing/rest-closure-reasons`.
- TC7 Given the result, when it is parsed, then it carries the command id, the expected receipt id, its new version and its status (`received`).
- TC8 Given the error table, when it is read, then `restDoesNotMatch` (`rest_does_not_match`) and `restReasonUnknown` (`rest_reason_unknown`) exist, each with a code and a message.
- TC9 Given the exports, when `closeRestDecisions` is read, then it is `accept, claim`.
- TC10 Given the reasons read with two reasons (code and label), when it is parsed, then it parses; given a reason with no label, then it is refused.

**Out of scope:** The server and the screen. The decision list of a goods receipt's discrepancies (the other contract task): this task needs none of it. A decision `return` or `inspect` on a closed rest: R5 allows `accept` and `claim` only.
**Depends on:** -.
**Size:** about 170 lines.
**Recorded defaults:** The command names expected receipt lines (their ids), not order lines. The `commandId` is a UUIDv7 the client makes once per intent (rule 11). The command carries no instant and no business date; the server stamps both. `reasonCode` is a code of the pack topic for closing reasons; the server checks it against the pack's list. There is no second-person field: the person who closes is the approver when the tolerance asks for one. `restDoesNotMatch` is used when the lines are not exactly the lines that still expect something, each with its full quantity.

## RP4: Schema turn 1: the decision check takes `keep_open`, the document index covers `received`, and the rows that close a rest
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**RBP reads before merge.** A schema change: a constraint of a table that holds posted history, a unique index, and a new table with its own row-level security.

**Why.** Three changes need the database. (1) `goods_receipt_discrepancy` has a CHECK built from the decision list, so a `keep_open` row would be refused. (2) R4: the key that keeps a supplier's document number unique covers `received` as well as `draft` and `submitted`; today it covers the two because nothing sets `received`, and once a delivery becomes `received` its number would be free again. (3) R5: closing a rest writes append-only rows of their own, one per closed expected receipt line. The ADR names one migration for this amendment; the code needs two turns because the check, the index and two tables with their policy files are about 800 lines with tests, and a task is about 400 at most. This is the first turn; the projection table is the second.

**Goal:** The database accepts `keep_open` on a discrepancy, keeps a document number taken while its expected receipt is `received`, and has the append-only table that closing a rest writes.
**Module:** core/purchasing. **Schema journal:** purchasing turn 1 of the amendment, after RC2 and RC8: three migration files, the table, the row-level security in the next number, and the party scope in the number after that (RC8 takes the three before; the numbers are the next free ones at merge, 0032 to 0034 if RC2 is 0028 and RC8 is 0029 to 0031).
**Contract:** the contract task that adds `keep_open` and the contract task of the closing command (both merged).
**Generator:** `migration` for the first file (the constraint, the index and the table); the second file is the row-level security, built as for the other tables; the third is the output of `partyScopeSql` pasted in, as the header of `0023_received_unit_party_scope.sql` says.
**Files:** `core/purchasing/infra/schema.ts` (the CHECK takes `discrepancyDecisions`; the table `expectedReceiptLineClosure` with `branchScopeColumns()` and a composite `(tenant, branch, id)` foreign key to `expected_receipt_line`), `core/purchasing/infra/check-sql.ts` (`liveSupplierDocumentWhere`), `core/purchasing/infra/migration.json` (`appendOnlyTables`), `core/purchasing/infra/party-scope.ts` (`closed`, appended at the end of `partyScopes`), `core/purchasing/infra/expected-receipt-repository.ts` (`findNewestLiveReceipt`: the status list), `core/purchasing/application/packing-list-document.ts` (remove the cast of the live status), three new migration files, `core/purchasing/tests/policies.spec.ts` (its `branchTables` list takes the new table), `core/purchasing/tests/integration/purchasing-tables.integration.spec.ts`, `core/purchasing/tests/integration/expected-receipt-lookup.integration.spec.ts`, `core/purchasing/tests/integration/expected-receipt-line-closure-table.integration.spec.ts` (new).
**Copy this:** `core/purchasing/infra/migrations/0027_goods_receipt_line_lot_dates.sql` (a check added to an existing table), `core/purchasing/infra/migrations/0025_supplier_document_year.sql` (an index dropped and recreated), and `goods_receipt_pallet_closure` in `core/purchasing/infra/received-unit-schema.ts` with `core/purchasing/tests/integration/package-weight-tables.integration.spec.ts` (an append-only table and its tests).

**Acceptance tests (integration)**
- TC1 Given a short discrepancy row, when it is stored with the decision `keep_open`, then it is stored.
- TC2 Given a row with a decision outside the five (`send_back`), when it is stored, then the database refuses it.
- TC3 Given a database that holds discrepancies with each of the four old decisions, when the migration has run, then they are all still there and unchanged.
- TC4 Given an expected receipt of supplier S, document D and year Y in status `received`, when another expected receipt of S, D and Y is saved, then the database refuses it; given the first is `submitted` or `draft`, then it is refused as before; given it is voided, then the new one is accepted.
- TC5 Given a re-sent packing list whose document belongs to an expected receipt in status `received`, when the preview looks the document up, then it finds the live receipt, as it does for `submitted`, and no database error comes back.
- TC6 Given two tenants, when each reads and writes closing rows, then neither sees the other's (the two-tenant suite of `@loomtiq/testing`).
- TC7 Given a stored closing row, when the app role updates or deletes it, then the database refuses.
- TC8 Given a supplier session, when it reads or writes a closing row, then nothing is visible and nothing is stored (`closed`).
- TC9 Given a closing row with a decision other than `accept` or `claim`, a quantity of zero or below, or a reason code outside 1 to 40 characters, when it is stored, then the database refuses it.
- TC10 Given a closing row that names an expected receipt line of another branch, when it is stored, then the composite foreign key refuses it.
- TC11 Given the new table, when `tests/policies.spec.ts` runs, then it passes: the table is in `branchTables`, has its scope in `partyScopes` and its policies in the party scope migration, appended at the end, and the case that the scope list equals the declared tables stays green.

**Checks to run (not cases):** `pnpm db:migrate:check` and `pnpm db:rls:check` pass.

**Out of scope:** Writing closing rows (a later task). Any rule that says `keep_open` is for `short` only (the contract and the confirm do that). `findAwaitedReceiptOfAnyYear`, which keeps its test that no goods receipt is confirmed: a re-sent packing list with no date, for a delivery that has a confirmed part, is therefore not found as live, and the new expected receipt it makes is a new document. The "replace" offer of the packing list screen for a delivery with a confirmed part: the void it needs is refused with `expectedReceiptInUse`, and the dialog already shows that refusal. A change of `infra/party-scope.sql-escape.ts` (it writes the policies of a closed table already; if it had to change, this task stops, because that file needs the CTO office, rule 5). No new raw SQL file.
**Depends on:** RP2, RP3, RC2, RC8.
**Size:** about 400 lines.
**Recorded defaults:** The migration drops the constraint `goods_receipt_discrepancy_disposition_chk` and adds the same name with five values, and drops and recreates `expected_receipt_live_supplier_document_uidx` with the wider status list, in one transaction, with no data change; a number is free again only when its expected receipt is voided, and a `received` one cannot be voided (R4, R9). The closing table: `expected_receipt_id`, `expected_receipt_line_id`, `quantity_value`, `unit`, `decision`, `reason_code`, `note` (null allowed), `needed_approval` (true when the tolerance asked for a second person; that person is the row's creator, so no second user column repeats it), `closed_on` (the branch's business date, rule 4) and the standard columns. No unique key per line, so a rest may be closed again if quantities ever come back. No header table: the rows of one command share one creator and one creation time. The CHECK is changed in this turn together with the contract, so until the contract task and this task are both merged nothing accepts or stores `keep_open`; the two merge back to back.

## RP5: Schema turn 2: the projection of each expected receipt line
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**RBP reads before merge.** A new table with its own row-level security.

**Why.** R3: what is still expected is a projection per expected receipt line (declared, received so far, shortage closed, still expected), written in the confirm transaction and rebuildable from the goods receipts, as the received quantity of an order line is (§3 of the ADR). This task is the table only.

**Goal:** `purchasing.expected_receipt_line_progress` exists with forced row-level security, passes the two-tenant suite, and has its party scope.
**Module:** core/purchasing. **Schema journal:** purchasing turn 2 of the amendment, after turn 1: three migration files, the table, the row-level security in the next number, and the party scope in the number after that (the three numbers after turn 1's).
**Contract:** none.
**Generator:** `migration` for the first file; the second file is the row-level security, built as for the other tables; the third is the output of `partyScopeSql` pasted in, as the header of `0023_received_unit_party_scope.sql` says.
**Files:** `core/purchasing/infra/schema.ts` (table `expectedReceiptLineProgress` with `branchScopeColumns()` and a composite `(tenant, branch, id)` foreign key to `expected_receipt_line`), `core/purchasing/infra/party-scope.ts` (entry appended at the end of `partyScopes`), three new migration files, `core/purchasing/tests/policies.spec.ts` (its `branchTables` list takes the new table), `core/purchasing/tests/integration/expected-receipt-line-progress-table.integration.spec.ts` (new).
**Copy this:** `core/purchasing/infra/received-unit-schema.ts` for the table style, and `core/purchasing/tests/integration/received-unit-tables.integration.spec.ts` for the two-tenant and supplier tests.

**Acceptance tests (integration)**
- TC1 Given two tenants, when each reads and writes progress rows, then neither sees the other's (the two-tenant suite of `@loomtiq/testing`).
- TC2 Given one expected receipt line, when two rows are stored for it, then the database refuses the second (one row per line).
- TC3 Given a row with a negative quantity in any of the four quantity columns, or a `still_expected_value` above `declared_value`, when it is stored, then the database refuses it.
- TC4 Given a supplier session, when it reads progress rows, then it sees only those of its own expected receipts; when it inserts, updates or deletes a row, then the database refuses (`supplierWrites: 'none'`).
- TC5 Given a row that names an expected receipt line of another branch, when it is stored, then the composite foreign key refuses it.
- TC6 Given the table, when `tests/policies.spec.ts` runs, then it passes: the table is in `branchTables`, has its scope in `partyScopes` and its policies in the party scope migration, appended at the end, and the case that the scope list equals the declared tables stays green.
- TC7 Given a tenant with an expected receipt that was confirmed before this migration, when the migration has run, then it has no progress row and its status is unchanged: the migration backfills nothing.

**Checks to run (not cases):** `pnpm db:migrate:check` and `pnpm db:rls:check` pass.

**Out of scope:** Writing rows (a later task). A change of `infra/party-scope.sql-escape.ts`: it writes the policies of this kind already, and a change would need the CTO office (rule 5). No new raw SQL file.
**Depends on:** RP4.
**Size:** about 260 lines.
**Recorded defaults:** Columns: `expected_receipt_id`, `expected_receipt_line_id` (unique with the tenant), `declared_value`, `received_value`, `closed_value`, `still_expected_value` (all `quantityColumn`), `unit`, `kept_open_since` (a business date, null when nothing is kept open) and the standard columns. It is not append-only: it is a projection that is rewritten when a part is confirmed or reversed, and the history is in the goods receipts. Scope: `follows` `expected_receipt` with `supplierWrites: 'none'`, because the declared-quantity check that runs under a supplier session at submit must read the rest of a part-received delivery (ADR-0031 D4 and Q10). An expected receipt confirmed before this change keeps no rows and is read as a delivery with nothing still expected.

## RP6: Domain: what is still expected after each part and each closing
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It decides what is still expected, which every later comparison, tolerance and status uses.

**Why.** R3 says what is still expected per expected receipt line is declared, received so far, shortage closed and still expected, and can be rebuilt from the goods receipts. The arithmetic must be one pure function that the confirm, the closing of a rest and a rebuild all call, so that the three cannot disagree.

**Goal:** A pure, exact function folds a line's history (parts and closings, in order) into its declared, received, closed and still-expected quantities.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none new (quantities are decimal strings, as `@loomtiq/decimal` handles them).
**Generator:** none.
**Files:** `core/purchasing/domain/line-progress.ts` (new: `foldLineProgress`), `core/purchasing/domain/index.ts` (export `foldLineProgress` and its types, as the other rules are), `core/purchasing/tests/line-progress.spec.ts` (new).
**Copy this:** `core/purchasing/domain/accepted-quantity.ts` (exact decimals, pure, no imports from the module's other layers) and its tests in `core/purchasing/tests/receipt-rules.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given a line that declares 86, when a part counts 82 and keeps 4 open, then received is 82, closed is 0 and still expected is 4.
- TC2 Given that state, when a second part counts 4 and keeps nothing open, then received is 86 and still expected is 0.
- TC3 Given a line that declares 86, when a part counts 82 and keeps nothing open (the 4 short are claimed), then closed is 4 and still expected is 0: a shortage that is not kept open is closed.
- TC4 Given a line that declares 86, when a part counts 90, then received is 90, closed is 0 and still expected is 0, never below zero.
- TC5 Given 4 still expected, when a closing of 4 is applied, then closed grows by 4 and still expected is 0.
- TC6 Given a part that keeps more open than its shortage (counts 82 of 86, keeps 6), when it is folded, then the kept quantity is cut to the shortage, so still expected is 4. The confirm refuses such a part before it gets here.
- TC7 Given 3 still expected, when a closing of 4 is applied, then only 3 is closed and still expected is 0.
- TC8 Given decimals (a part of 0.1 and a part of 0.2 against a declared 0.3), when they are folded, then received is exactly 0.3 and still expected is exactly 0.
- TC9 Given the state of TC1, when a second part counts 3 and keeps 1 open, then received is 85, closed is 0 and still expected is 1.
- TC10 Given the state of TC1, when a second part counts 3 and keeps nothing open, then received is 85, closed is 1 and still expected is 0.
- TC11 Given the state of TC1, when a second part counts 6, then received is 88 and still expected is 0.
- TC12 Given the same events folded twice, when the two answers are compared, then they are equal: the fold has no hidden state.

**Out of scope:** Reading the goods receipts, storing anything, tolerance (the next domain task), the status of the expected receipt.
**Depends on:** -.
**Size:** about 170 lines.
**Recorded defaults:** The shortage of a part is the still-expected quantity before it, less what it counted, never below zero. The part keeps open the smaller of what it asks for and that shortage; the rest of the shortage is closed. Still expected after a part is declared less received less closed, never below zero. "Received" is the counted quantity (what arrived), not the accepted quantity: a damaged roll arrived and is not still expected. All quantities of a line share one unit; the function is given strings and does not convert.

## RP7: Domain: tolerance of a part and of a closed rest (R6)
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It changes when a second person is needed.

**Why.** R6: the lower limit is judged against what the expected receipt still expects (against the order line's open quantity when there is no expected receipt), a quantity kept open counts as if it had arrived, the upper limit stays against the order line's open quantity, and closing a rest is judged like a shortage, with the sum of the shortages closed on the line against the declared quantity. Today `checkTolerance(openValue, countedValue)` calls a packing list for part of an order line "under".

**Goal:** Two pure functions give the tolerance result and the approval need of a part and of a closed rest, and the old function keeps its meaning.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none new (`toleranceResults` exists).
**Generator:** none.
**Files:** `core/purchasing/domain/receipt-tolerance.ts` (new `checkReceiptTolerance`, `checkRestClosureTolerance`), `core/purchasing/domain/index.ts` (exports), `core/purchasing/tests/receipt-rules.spec.ts`.
**Copy this:** `checkTolerance` in the same file (scaled by 100 so no division is needed).

**Acceptance tests (unit)**
- TC1 Given no expected receipt (still expected is null), when a count is judged, then the answer is the same as `checkTolerance(open, counted)` for 20 values around the limits, including exactly the upper and the lower limit.
- TC2 Given an order line open 100 and a packing list that expects 40, when 40 are counted, then the result is within and no approval is needed (today it is under).
- TC3 Given still expected 86, counted 82 and 4 kept open, when it is judged, then the result is within (82 plus 4 is 86).
- TC4 Given still expected 86, counted 80 and 2 kept open, when it is judged, then 82 is not below the lower limit 81.7 and the result is within; given counted 70 and nothing kept, then it is under and needs approval.
- TC5 Given order line open 100 and still expected 40, when 106 are counted, then the result is over (against the order line) and needs approval; given 104, then within.
- TC6 Given a count above the packing list but within the order line's open quantity (45 counted, 40 expected, 100 open), when it is judged, then the result is within.
- TC7 Given still expected 100, when 90 are counted with 5 kept open (exactly the lower limit 95), then the result is within; given 89.99 counted with 5 kept, then it is under.
- TC8 Given still expected 0 and an order line open 10, when 5 are counted, then the result is within; when 11 are counted, then it is over.
- TC9 Given an order line the packing list does not name (no still-expected quantity), when a count is judged, then the order line's open quantity is the basis, as today.
- TC10 Given still expected 86, counted 70, 10 kept open and a claimed short of 6, when it is judged, then 80 is below the lower limit 81.7 and the result is under and needs approval.
- TC11 Given a declared 86, shortages already closed 0 and a rest of 4.3 to close, when it is judged, then the closing is within; given 4.31, then it is beyond and needs a second person.
- TC12 Given a declared 86, shortages already closed 3 on the line and a rest of 2, when it is judged, then the sum of 5 is judged and is beyond; given 3 closed and a rest of 1, then 4 is within.

**Out of scope:** Reading data, the approver rules, the contract, screens. A tolerance by supplier or item class (§7 of the ADR names a decision table that does not exist; the constants stay).
**Depends on:** RP6.
**Size:** about 220 lines.
**Recorded defaults:** The limits stay the constants of `receiptTolerance` (5 percent over and under, approval beyond). A closed rest is judged as `checkTolerance(declared, declared less the sum of shortages closed)`: the result is under when the sum is more than 5 percent of the declared quantity. A quantity kept open is added to the counted quantity for the lower limit only; for the upper limit the counted quantity alone is used. When there is an expected receipt and the order line is not on it (a line the packing list does not name), the order line's open quantity is the basis, as today.

## RP8: The closing rows: repository
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** R5: closing a rest writes append-only rows, and the projection counts them as closed. This task is the code that inserts and reads them, so that the rule task and the command do not write SQL themselves (rule 2: only `infra/` writes the module's tables).

**Goal:** `infra/` can insert the closing rows of one command and read the closed quantity and the rows of an expected receipt.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract task of the closing command (merged): its decisions.
**Generator:** none.
**Files:** `core/purchasing/infra/line-closure-repository.ts` (new: `insertClosures`, `findClosuresOf`, `sumClosedByLine`), `core/purchasing/infra/index.ts`, `core/purchasing/tests/integration/line-closure-repository.integration.spec.ts` (new).
**Copy this:** `core/purchasing/infra/package-weight-repository.ts`.

**Acceptance tests (integration)**
- TC1 Given a closing of two lines, when it is inserted, then both rows are stored with the same creator and time, the decision, the reason code, the business date and `needed_approval` false.
- TC2 Given a closing that needed a second person, when it is inserted, then `needed_approval` is true on every row.
- TC3 Given two closings on one line, when the closed sums are read, then each line's sum is the exact decimal total.
- TC4 Given another tenant, when the rows of an expected receipt are read, then its rows are not returned.

**Out of scope:** The rules, the command, the audit rows.
**Depends on:** RP4.
**Size:** about 110 lines.
**Recorded defaults:** The repository takes the business date from the caller, never from the clock (rule 4). The rows of one command are inserted in one statement.

## RP9: The projection: repository and the facts it is rebuilt from
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.** It only stores and reads; the rules are in the domain task before it.

**Why.** R3: what is still expected is stored per expected receipt line and can be rebuilt from the goods receipts. This task reads and writes the projection rows, and reads the facts a rebuild needs: the counted quantity and the `keep_open` quantity of each confirmed goods receipt line.

**Goal:** `infra/` can read the projection of an expected receipt, replace it, and read the confirmed parts of an expected receipt in the order they were confirmed.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `core/purchasing/infra/line-progress-repository.ts` (new: `findProgressOf`, `replaceProgress`), `core/purchasing/infra/line-progress-facts.ts` (new: `findConfirmedPartsOf`, `findDeclaredLinesOf`), `core/purchasing/infra/index.ts`, `core/purchasing/tests/integration/line-progress-repository.integration.spec.ts` (new).
**Copy this:** `core/purchasing/infra/package-weight-repository.ts` for a repository that stamps rows, and `core/purchasing/infra/goods-receipt-repository.ts` (`findGoodsReceiptLines`, `findDiscrepancies`) for the queries.

**Acceptance tests (integration)**
- TC1 Given an expected receipt with two lines, when the projection is replaced with two rows, then `findProgressOf` returns both with the quantities as stored.
- TC2 Given stored rows, when the projection is replaced again, then the rows are updated in place with their version raised and no second row exists per line.
- TC3 Given an expected receipt with two confirmed goods receipts and one discarded draft, when the parts are read, then only the two confirmed ones come back, ordered by their confirm time and then their id, each with the counted quantity and the `keep_open` quantity of each line, and the id of the person who confirmed it and of the person who saved it last.
- TC4 Given a goods receipt of another expected receipt, when the parts are read, then it is not returned.
- TC5 Given a tenant B, when tenant A's rows and parts are read, then none of B's are returned.
- TC6 Given the declared lines of an expected receipt, when they are read, then each line has its id, order line id, quantity and unit.
- TC7 Given one part with two goods receipt lines for the same order line (counted 40 and 42, kept 1 and 2), when the parts are read, then they come back summed by order line: counted 82, kept 3.

**Out of scope:** The arithmetic (domain), the status change, the writes at confirm.
**Depends on:** RP5.
**Size:** about 260 lines.
**Recorded defaults:** "The person who confirmed" is `updated_by` of the confirmed goods receipt row: a confirmed receipt is never updated again, so the column keeps the confirmer. A discarded goods receipt is never a part. There is no reversed status in the code today (`goodsReceiptStatuses` is draft, confirmed, discarded), so "not reversed" in R3 reads as "confirmed and not discarded" until a reversal exists.

## RP10: Recompute what is still expected, and the status of the expected receipt
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It writes the quantities and the status that every part decides on.

**Why.** R3 and R4: the projection is written when a goods receipt is confirmed, can be rebuilt from the goods receipts, and the expected receipt becomes `received` when nothing is still expected. One function that rebuilds the projection from the confirmed parts and the closings and sets the status from the result serves the confirm and the closing of a rest, so the two cannot disagree.

**Goal:** One application function recomputes an expected receipt's projection, sets its status to `received` when nothing is still expected, and answers what is still expected, also for a delivery confirmed before this change.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none new.
**Generator:** none.
**Files:** `core/purchasing/application/line-progress.ts` (new: `recomputeExpectedReceiptProgress`, `readStillExpected`), `core/purchasing/tests/integration/line-progress.integration.spec.ts` (new).
**Copy this:** `core/purchasing/application/waiting-charge-record.ts` for a function that works in the caller's transaction and returns audit rows.

**Acceptance tests (integration)**
- TC1 Given an expected receipt declaring 86 on one line with one confirmed part that counted 82 and kept 4 open, when it is recomputed, then the row has declared 86, received 82, closed 0, still expected 4, `kept_open_since` is the business date that part was confirmed on, and the status stays `submitted`.
- TC2 Given a second confirmed part of 4, when it is recomputed, then still expected is 0, `kept_open_since` is null and the status is `received`.
- TC3 Given a second part that counted 3 and kept 1 open, when it is recomputed, then received is 85, still expected is 1 and `kept_open_since` is still the date of the first part that left something open.
- TC4 Given an expected receipt with two lines where the part counted only the first, when it is recomputed, then the second line has a row with its full declared quantity still expected, and the status stays `submitted`.
- TC5 Given a closing of the rest of 4, when it is recomputed, then closed is 4, still expected is 0 and the status is `received`.
- TC6 Given one part with two goods receipt lines for the same order line (counted 40 and 42), when it is recomputed, then the counts and the kept quantities are summed for the one expected receipt line (received 82).
- TC7 Given an expected receipt confirmed before this change (a confirmed goods receipt, no rows), when `readStillExpected` is asked, then it answers that nothing is still expected and says it is such a delivery; given an expected receipt with no confirmed goods receipt, then it answers the declared quantities.
- TC8 Given a recompute that finds nothing to change, when it runs, then it writes no row and no audit row.
- TC9 Given a draft or voided expected receipt, when it is recomputed, then the recompute refuses it.
- TC10 Given a stale version of the expected receipt, when the recompute writes the status, then it refuses with the version conflict and writes nothing.

**Out of scope:** Calling it from the confirm and from the closing (the tasks that follow). A backfill of old deliveries. Anything for a goods receipt reversal: none exists (see the notes of this plan).
**Depends on:** RP8, RP9, RP4.
**Size:** about 330 lines.
**Recorded defaults:** A recompute writes a row for every line of the expected receipt, also for a line the parts did not name. `kept_open_since` is the `confirmed_on` of the earliest part whose kept quantity is still part of what is expected; it is null when nothing is expected. A delivery confirmed before this change has no rows: nothing is still expected on it, its status stays `submitted`, the board shows it as `confirmed` (tested in the stage task), and no backfill runs. The recompute locks the expected receipt row and re-reads its version before it writes; the confirm already holds the goods receipt row, so the order is goods receipt, then expected receipt, as in the draft save, and the closing command never locks a goods receipt row. `changeExpectedReceiptRow` already takes any `ExpectedReceiptStatus`, so the repository does not change.

## RP11: Packing lists count the rest of a part-received delivery as declared
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It decides how much of an order line may still be promised, also under a supplier session.

**Why.** Today the quantity declared by live expected receipts leaves out any expected receipt that has a confirmed goods receipt, because the received quantity then counts against the order line instead. With parts, the rest of a part-received delivery is neither received nor closed: if it is left out, a second packing list can promise the same quantity again (`assertDeclaredWithinTolerance`, the open order lines read and the packing list lookups all use this sum).

**Goal:** The sum of declared quantities by order line counts, for an expected receipt that has a confirmed part, what is still expected on it, and for one with no part its declared quantity, as before.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `core/purchasing/infra/open-line-queries.ts` (`sumDeclaredByOrderLine`), `core/purchasing/tests/integration/declared-quantity.integration.spec.ts`, `core/purchasing/tests/integration/open-order-lines.integration.spec.ts`, `core/purchasing/tests/integration/supplier-submits.integration.spec.ts`.
**Copy this:** `sumDeclaredByOrderLine` itself, and the cases of `declared-quantity.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given an order line of 100 and an expected receipt declaring 86 with one part that counted 82 and kept 4 open, when the sum declared by others is read, then it is 4 (the order line's open quantity is 18).
- TC2 Given that state, when another packing list declares 14, then it is accepted; when it declares 20, then it is refused as beyond the tolerance (4 plus 20 is above 18 plus 5 percent).
- TC3 Given the same state read in a supplier session of the same supplier, when the sum is read, then the result is the same (the projection is readable there).
- TC4 Given an expected receipt with no confirmed part, when the sum is read, then it counts its declared quantity as before.
- TC5 Given an expected receipt that is `received`, or confirmed before this change (no rows), when the sum is read, then it counts 0 as before.
- TC6 Given the open order lines read, when it is called, then the declared quantity of a line shows the same sum, and the sum is still one query (a fixed number of statements, R23).

**Out of scope:** The projection's writes, any contract change. `findAwaitedReceiptOfAnyYear`, which keeps its test that no goods receipt is confirmed.
**Depends on:** RP10.
**Size:** about 200 lines.
**Recorded defaults:** For each expected receipt line the sum takes the projection's still-expected quantity when a row exists; otherwise the declared quantity when the expected receipt has no confirmed goods receipt; otherwise 0. The status filter `draft` or `submitted` stays, because a `received` receipt has nothing still expected.

## RP12: Confirm writes the projection and sets `received` in its own transaction
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It decides when a delivery is complete.

**Why.** R3 and R4: the projection is written in the confirm transaction, and the expected receipt becomes `received` when a goods receipt is confirmed and nothing is still expected. If inventory refuses the posting, the projection and the status must roll back with the number and the rows.

**Goal:** The confirm command recomputes the projection of its expected receipt and sets the status in the same transaction, and audits both.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none new.
**Generator:** none.
**Files:** `core/purchasing/application/goods-receipt-confirm.ts` (after `storeConfirmation`), `core/purchasing/tests/integration/goods-receipt-confirm.integration.spec.ts`, `core/purchasing/AGENTS.md` and `core/purchasing/README.md` (the confirm paragraph and the glossary: "still expected", "part").
**Copy this:** how `recordWaitingCharge` is called after `storeConfirmation` and returns its audit rows.

**Acceptance tests (integration)**
- TC1 Given an expected receipt of 86, when a part of 82 that keeps 4 open is confirmed, then the projection has still expected 4 and the status is `submitted`.
- TC2 Given that state, when a second draft for 4 (inserted by the fixture with expected quantity 4: the draft task makes the command do it) is confirmed, then still expected is 0 and the status is `received`.
- TC3 Given an expected receipt of 86 whose single goods receipt counts 86, when it is confirmed, then the status is `received` at once.
- TC4 Given a part of 82 whose short of 4 is claimed, when it is confirmed, then closed is 4 and the status is `received`.
- TC5 Given inventory refuses the receive, when the confirm fails, then the projection, the status, the number and the waiting charge are exactly as before (one transaction).
- TC6 Given the same `commandId` sent again, when the confirm runs, then the stored result comes back and the projection is not written a second time.
- TC7 Given a goods receipt with no expected receipt, when it is confirmed, then no progress row and no status change are written.
- TC8 Given a confirm, when its audit rows are read, then they include the status change of the expected receipt and the changed progress rows.
- TC9 Given a confirm of a second part during a second gate visit, when it runs, then its waiting charge and the progress are both written (the charge is one per visit, as before).

**Out of scope:** Closing a rest, reversal, stage, screens.
**Depends on:** RP10, RP2, RP4.
**Size:** about 230 lines.
**Recorded defaults:** Order against other work: #1554 changes the confirm beside this task; the later one rebases. The confirm result does not change (rule 11). The confirm already holds the goods receipt row; the recompute then locks the expected receipt row (goods receipt first, as in the draft save). The step this leaves: the confirm accepts `keep_open` from here on, while the checks of R2 (beyond the shortage, the tolerance) arrive in the two tasks after this one; they land together and nothing is deployed between this task and them. The recompute runs after the stock is posted and before the audit rows are returned, in the command's transaction. A confirm that keeps something open leaves the expected receipt `submitted`; no new status is created for "part received": that is a stage of the board, not a status (R4).

## RP13: A new draft is compared with what is still expected
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It changes what a draft is compared with, and when a draft is refused.

**Why.** R1 and R3: a second goods receipt for one expected receipt is allowed, and a new draft is compared with what is still expected, not with the declared quantity. R2: a `keep_open` quantity must fit the shortage, and exists only on a receipt with an expected receipt. R4 and R9: nothing is received against a delivery that has nothing still expected; before any part is confirmed, a correction is a void and a new expected receipt.

**Goal:** Saving a draft stores the still-expected quantity as the line's expected quantity, refuses a delivery with nothing still expected, and refuses a `keep_open` that does not fit.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract tasks for `keep_open` and its refusals (merged).
**Generator:** none.
**Files:** `core/purchasing/application/goods-receipt-draft.ts` (`checkedLines`, `assertExpectedReceiptUsable`), `core/purchasing/tests/integration/goods-receipt-draft.integration.spec.ts`, `core/purchasing/tests/integration/goods-receipt-draft-repoint.integration.spec.ts`.
**Copy this:** the existing `assertExpectedReceiptUsable` and its tests in `goods-receipt-draft.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given an expected receipt of 86 with a confirmed part of 82 that kept 4 open, when a new draft counts 4, then the line's expected quantity is 4 and no discrepancy is needed.
- TC2 Given the same, when the draft counts 3, then a discrepancy is needed for the 1 short, as for any shortage.
- TC3 Given an expected receipt with no confirmed part, when a draft is saved, then the line's expected quantity is the declared quantity, as today.
- TC4 Given an expected receipt in status `received`, or one confirmed before this change, when a draft is saved against it, then it is refused naming `expectedReceiptId` with the message of `nothingStillExpected`.
- TC5 Given still expected 4 and a draft that counts 0 with a `keep_open` short of 5, when it is saved, then it is refused naming the discrepancy's quantity with the message of `keepOpenBeyondShortage`; with 4, it is saved.
- TC6 Given a draft with two `keep_open` shorts on one line whose sum is above the shortage, when it is saved, then it is refused the same way.
- TC7 Given a draft with no `keep_open`, when it is saved, then it behaves as today.
- TC8 Given a draft against a voided expected receipt, when it is saved, then it is refused as today; given an expected receipt with a confirmed part, when its void is asked, then it is refused as today (`expectedReceiptInUse`).
- TC9 Given a goods receipt with no expected receipt, when a draft is saved, then nothing changes.
- TC10 Given a delivery confirmed before this change that has an open second draft (the old code allowed it), when that draft is saved again, then it is refused with `nothingStillExpected`.

**Out of scope:** The tolerance and approval (confirm), the projection's write, screens.
**Depends on:** RP12, RP2, RC2.
**Size:** about 260 lines.
**Recorded defaults:** An open draft of a delivery confirmed before this change is discarded and the receipt handled by hand: a re-save is refused (TC10). The step this leaves: until this task and the tolerance task merge, a `keep_open` can be saved and confirmed without the checks of R2; nothing is deployed in between. An order line that the expected receipt has but with nothing still expected has expected quantity 0, so any count is excess. An order line the expected receipt does not name keeps the order line's open quantity as its expected quantity, as today. The quantity kept open on a line must be at most the shortage (the expected quantity less the counted quantity, never below zero), summed over the line's `keep_open` discrepancies. Order against other work: the note task (RC2) changes `goods-receipt-draft.ts` too; the later one rebases.

## RP14: Confirm: `keep_open` and the tolerance of R6
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It changes when a second person confirms, and what the confirm accepts.

**Why.** R2 and R6: the confirm accepts the decision `keep_open` on a short, judges the lower limit against what is still expected with the kept quantity counted as arrived, judges the upper limit against the order line's open quantity, and does not ask for a second person for a part whose whole shortage is kept open (Q2a).

**Goal:** `ConfirmGoodsReceipt` uses the new tolerance function and accepts `keep_open`.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract tasks for `keep_open` and its refusals (merged).
**Generator:** none.
**Files:** `core/purchasing/application/goods-receipt-confirm.ts` (`assertConfirmable`, `confirmableDraft`), `core/purchasing/application/accepted-lines.ts` (the kept quantity of a line), `core/purchasing/tests/integration/goods-receipt-confirm.integration.spec.ts`.
**Copy this:** the tolerance and approval cases already in `goods-receipt-confirm.integration.spec.ts`, and `assertApproved` in the same file.

**Acceptance tests (integration)**
- TC1 Given an expected receipt of 86 and a draft that counts 82 with a `keep_open` short of 4, when a clerk without the approve key confirms, then it is confirmed: 82 are posted and no second person is needed.
- TC2 Given a draft that counts 70 of 86 with a `claim` short of 16, when a clerk without the approve key confirms, then it is refused with `approvalRequired`; when the person who counted confirms with the approve key, then it is refused with `samePersonApproval`; when another person with the key confirms, then it is confirmed.
- TC3 Given an order line open 100 and a packing list that expects 40, when 40 are counted and confirmed, then no second person is needed (before this change it was).
- TC4 Given 104 counted against an order line open 100 and a packing list expecting 40, when it is confirmed, then no second person is needed; given 106, then the approve key is needed.
- TC5 Given a goods receipt with no expected receipt, when it is confirmed, then the count is judged against the order line's open quantity as before, with the same results.
- TC6 Given a draft that counts 70 of 86 with 10 kept open and a `claim` short of 6, when a clerk without the approve key confirms, then it is refused with `approvalRequired` (80 is below the lower limit).
- TC7 Given a `keep_open` quantity above the shortage, when the draft is confirmed, then it is refused with `keepOpenBeyondShortage`.
- TC8 Given a confirm with no `keep_open` anywhere, when it runs, then the posted quantities and the movement are exactly as before.

**Out of scope:** Writing the projection and the status (the projection task, merged before). The read's `toleranceCheck` and `needsApproval` (the reads task). "Approve and confirm" as a separate step (W1).
**Depends on:** RP7, RP13.
**Size:** about 280 lines.
**Recorded defaults:** The goods receipt line already stores the expected quantity and the open quantity as saved, so the tolerance reads them from the line and takes the kept quantity from its `keep_open` discrepancies. A `keep_open` discrepancy posts nothing and removes nothing from the accepted quantity (a short never reached the count). The second person at confirm stays the one who did not count (`lastSavedBy`), as today. This task merges with the draft task in one window: until then a `keep_open` can be saved and confirmed without the checks of R2, and nothing is deployed in between.

## RP15: A declared package is received once, and the packages still expected
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It decides whether stock is posted twice for one package.

**Why.** R3: a declared package is received once; a package on a confirmed goods receipt that was not reversed is refused on another. The scan already refuses a package that any non-discarded goods receipt of the expected receipt holds (`findEarlierReceiptOfPackage`), and only one draft can be open for an expected receipt, so a second receipt cannot get a held package in another way. This task pins that rule across parts with tests, and adds what the board needs: which declared packages are still expected.

**Goal:** The refusal across parts is covered by tests, and one query answers which declared packages are still expected.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none new (`packageAlreadyReceived` exists).
**Generator:** none.
**Files:** `core/purchasing/infra/package-scan-queries.ts` (`findPackagesStillExpected`), `core/purchasing/tests/integration/received-unit-record.integration.spec.ts`, `core/purchasing/tests/integration/received-packages.integration.spec.ts`.
**Copy this:** `findEarlierReceiptOfPackage` in `core/purchasing/infra/package-scan-queries.ts`, and its cases in `received-unit-record.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a package scanned on a confirmed part, when the same package is scanned on a second draft of the same expected receipt, then the scan is refused with `packageAlreadyReceived`, naming the package, its pallet and the receipt number.
- TC2 Given a package scanned on a draft that was then discarded, when it is scanned on another draft, then it is accepted.
- TC3 Given an expected receipt of four packages where two were received, when the packages still expected are read, then the two others come back with their labels, for the lines that still expect something.
- TC4 Given a package of a line with nothing still expected, when the packages still expected are read, then it is not in the list.
- TC5 Given an expected receipt with no received unit at all (receiving by count only), when the packages still expected are read, then all packages of the lines that still expect something come back.
- TC6 Given tenant B, when tenant A's packages are read, then none of B's come back.

**Out of scope:** A check at confirm (no path reaches it). A reversal that frees a package (none exists). A package received on a goods receipt of another expected receipt.
**Depends on:** RP12.
**Size:** about 170 lines.
**Recorded defaults:** "Not reversed" is "not discarded" until a reversal exists. A package is "still expected" when its line still expects something and no non-discarded goods receipt holds a unit for it. A delivery received by count alone, with no units, therefore keeps every package of a line that still expects something: the board counts packages, and the quantity is the figure that decides.

## RP16: Pack topic for the reasons of a closed rest: schema, port, read and route
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**RBP reads before merge.** A new route and a new read of pack data.

**Why.** ADR-0025 §7 says reason codes come from the pack. R5 asks for a reason code on every line of a closed rest. The package weight rules are the pattern: a topic schema in purchasing's domain, a port the host fills, a read and a route that give the screen the codes with their words. This task is the purchasing side; the pack files and the host loader are the two tasks after it.

**Goal:** Purchasing knows the pack topic `rest-closure`, takes its reasons through a port, and gives them to a screen through a read.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract task of the closing command (merged): the reasons read schema and its path.
**Generator:** none.
**Files:** `core/purchasing/domain/rest-closure-pack.ts` (new: `restClosurePackSchema`, `RestClosureReasons`), `core/purchasing/domain/package-weight-pack.ts` (`purchasingPackTopics` gains `'rest-closure'`), `core/purchasing/domain/index.ts`, `core/purchasing/index.ts`, `core/purchasing/application/ports.ts` (optional `restClosureReasons`), `core/purchasing/application/read-rest-closure-reasons.ts` (new), `core/purchasing/api/receiving-depth.controller.ts` (the route), `core/purchasing/tests/rest-closure-pack.spec.ts` (new), `core/purchasing/tests/route-permissions.spec.ts`, `core/purchasing/tests/integration/receiving-depth-api.integration.spec.ts`.
**Copy this:** `core/purchasing/domain/package-weight-pack.ts`, `core/purchasing/application/read-package-weight-reasons.ts` and the `packageWeightReasons` route in `core/purchasing/api/receiving-depth.controller.ts`.

**Acceptance tests (unit and integration)**
- TC1 Given a pack file with three reasons, each a code (lower case, digits, underscore, at most 40 characters) and a message key, when it is parsed with the topic schema, then it parses.
- TC2 Given a pack file with no reasons, or a code listed twice, or a code with a capital letter, when it is parsed, then it is refused naming the reason.
- TC3 Given `purchasingPackTopics`, when it is read, then `rest-closure` is in it beside `package-weight`.
- TC4 Given a host that wires reasons, when the read is called, then it answers each code with its label in the pack's order.
- TC5 Given a host that wires none, when the read is called, then it answers an empty list.
- TC6 Given the route, when its required permission is read, then it is `purchasing.goods-receipt.save`, and a user without it gets 403.
- TC7 Given a supplier user, when the route is called, then it is refused (the deny-by-default guard).

**Out of scope:** The pack files, the host loader, the server check of a code at closing (the rules task), the screen.
**Depends on:** RP3.
**Size:** about 250 lines.
**Recorded defaults:** The topic file is `purchasing/rest-closure.json` in a pack; each reason has `code` and `messageKey` as the weight reasons have. No wired reasons means an empty read; the closing then refuses every code (see the rules task), so an edition must ship the file. The existing hard-coded discrepancy reasons of the web app are not touched here.

## RP17: Pack data: the reasons for a closed rest, apparel and paints
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** The topic needs data. Both editions use the same neutral codes; the words are catalogue messages of each pack (rule 8: nothing about an industry in core).

**Goal:** Each industry pack has `purchasing/rest-closure.json` with three reasons and their English words, and the pack check accepts it.
**Module:** packs/industry (apparel and paints). **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `packs/industry/apparel/purchasing/rest-closure.json` (new), `packs/industry/paints/purchasing/rest-closure.json` (new), `packs/industry/apparel/i18n/en.json`, `packs/industry/paints/i18n/en.json`, `packs/industry/apparel/pack.json`, `packs/industry/paints/pack.json` (version), `packs/industry/apparel/CHANGELOG.md`, `packs/industry/paints/CHANGELOG.md`.
**Copy this:** `packs/industry/apparel/purchasing/package-weight.json` and the `pack.apparel.weightReason.*` keys of `packs/industry/apparel/i18n/en.json`.

**Acceptance tests (unit)**
- TC1 Given each pack's `rest-closure.json`, when it is parsed with the `rest-closure` topic schema, then it parses.
- TC2 Given each reason's message key, when it is looked up in the pack's English messages, then it has a word.
- TC3 Given the two packs, when their reason codes are compared, then they are the same three: `supplier_will_not_deliver`, `buyer_cancelled` and `delivered_elsewhere`.
- TC4 Given the pack check, when it runs on both packs, then it passes.
- TC5 Given each pack's version and changelog, when they are read, then the version is raised and the changelog names the new file.

**Out of scope:** The host loader (next task), reasons of discrepancies, other languages.
**Depends on:** RP16.
**Size:** about 80 lines.
**Recorded defaults:** The words are "The supplier will not deliver the rest", "The buyer cancelled the rest" and "Delivered another way". Message keys are `pack.<id>.restReason.<code>`. The paints pack gets a `purchasing` folder for the first time.

## RP18: Host: load the pack topic for closing reasons
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** The purchasing port needs the host to read the pack file and give the codes with their words, as it does for the package weight rules.

**Goal:** The API loads `rest-closure.json` from the edition's pack and wires it to purchasing's port.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/modules/pack-source.ts` (`loadRestClosureReasons`), `products/loomtiq/apps/api/src/modules/ports.ts` (the port line), `products/loomtiq/apps/api/src/modules/ports.spec.ts`.
**Copy this:** `loadPackageWeightRules` in `pack-source.ts` and its cases in `ports.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given the apparel pack, when the reasons are loaded, then there are three with their English words.
- TC2 Given a pack without the file, when the reasons are loaded, then the answer is none and the port gives an empty list.
- TC3 Given a pack file with a message key that has no English word, when the reasons are loaded, then it throws naming the key, as the weight reasons do.
- TC4 Given a pack file that does not match the topic schema, when it is loaded, then it throws naming the field.
- TC5 Given the wired ports, when `restClosureReasons` is called, then it answers the loaded reasons.

**Out of scope:** The pack files (the task before), the screens.
**Depends on:** RP16, RP17.
**Size:** about 120 lines.
**Recorded defaults:** The file name constant sits beside `PACKAGE_WEIGHT_FILE`. A missing file is not an error: the edition then has no way to close a rest.

## RP19: Rules for closing a rest: match, reason, tolerance and second person
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It decides who may close a shortage for good, and when a second person is needed.

**Why.** R5 and R6: the person who closes the rest needs `purchasing.goods-receipt.save`. Closing is judged like a shortage at confirm: the quantity closed is added to the shortages already closed on the line and the sum is judged against the declared quantity. Beyond the tolerance, the person who closes needs `purchasing.goods-receipt.approve` and must not be a person who confirmed the goods receipt that kept this line's shortage open (D31). Otherwise keeping a shortage open and closing it later would be a way round the second person. The reason of each line must be one of the pack's reasons (ADR-0025 §7).

**Goal:** One application function checks a closing against the lines that still expect something, the pack's reasons and the tolerance, and refuses it unless the right person closes.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract task of the closing command (merged): the input, `restDoesNotMatch` and `restReasonUnknown`.
**Generator:** none.
**Files:** `core/purchasing/application/rest-closure-check.ts` (new: `assertRestClosable`), `core/purchasing/infra/line-progress-facts.ts` (the people of the parts: a read added), `core/purchasing/tests/integration/rest-closure-check.integration.spec.ts` (new).
**Copy this:** `assertApproved` and `assertConfirmable` in `core/purchasing/application/goods-receipt-confirm.ts`, and `beyondToleranceDetail` in `core/purchasing/application/declared-quantity-check.ts` for a check that gives a detail string.

**Acceptance tests (integration)**
- TC1 Given an expected receipt with one line that has 4 still expected, when a closing of exactly 4 on that line with a reason from the pack is checked, then it passes with no second person needed (4 of 86 is within).
- TC2 Given the same line, when the closing names 3, or names a line that has nothing still expected, or leaves out a line that still expects something, then it is refused with `restDoesNotMatch`, naming the line.
- TC3 Given a reason code that is not in the pack's list, or a host that wires no list, when the closing is checked, then it is refused with `restReasonUnknown`, naming the code.
- TC4 Given a closing of 6 of 86 (beyond the tolerance), when a person without the approve key closes, then it is refused with `approvalRequired`.
- TC5 Given the same, when the person who confirmed the part that kept the shortage open closes with the approve key, then it is refused with `samePersonApproval`.
- TC6 Given clerk A saved the part and clerk B confirmed it, when A closes beyond the tolerance with the approve key, then it is refused with `samePersonApproval`.
- TC7 Given declared 100, part 1 (A confirmed) counted 80 and kept 20, and part 2 (B confirmed) counted 5 and kept 15, when a closing of 15 (beyond the tolerance) is checked for A, for B and for a third person C with the approve key, then A and B are refused with `samePersonApproval` and C passes with the answer that C is the approver.
- TC8 Given 3 closed earlier on the line (a part's shortage that was claimed) and a rest of 2, when it is checked, then the sum of 5 is judged and needs a second person.
- TC9 Given a closing of 4.3 of declared 86, when it is checked, then it is within; given 4.31, then it is beyond.
- TC10 Given a closing within the tolerance by a person who confirmed a part that kept the shortage open, when it is checked, then it passes: a second person is asked only beyond the tolerance.
- TC11 Given a person who confirmed or saved only parts that kept nothing open on this line, when that person closes the line beyond the tolerance with the approve key, then it passes.

**Out of scope:** Writing rows, the status change, the route, the command's version check and idempotency (the command task).
**Depends on:** RP7, RP8, RP10, RP16.
**Size:** about 320 lines.
**Recorded defaults:** The barred set is the tech lead's reading of D31 and R6: the confirmers (`updated_by` of the confirmed goods receipt row: only `moveGoodsReceipt` updates a confirmed row, and it stamps the actor) and the last savers (`last_saved_by`) of every part that has a `keep_open` discrepancy on that line while the line still expects something. The ADR is singular ("the person who confirmed the goods receipt that kept the shortage open"); the reading adds the last saver because D31 bars the person who entered the document, and adds every part because a rest can come from several parts. A person whose part's kept quantity was delivered later is still barred when the line has a rest after a later part (TC7): the rest is the sum of what was kept. Closing a line with no kept quantity (a claimed shortage of an older part) bars nobody. The check judges each line alone and refuses the whole closing if any line needs a second person who is missing. The closer's key set is the `granted` set the command options carry, as in the confirm. The detail strings name the line, the quantity and the declared quantity (R16).

## RP20: The command that closes a rest
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It closes a shortage for good, and its key is `purchasing.goods-receipt.save`, not the key a supplier user holds.

**Why.** R5: one command closes what is still expected on an expected receipt, with a decision and a reason code for each line. It is a record of its own and edits no goods receipt. Nothing closes the rest by itself. Closing does not close the order line: the supplier may still deliver it under another packing list.

**Goal:** `closeExpectedReceiptRestCommand` writes the closing rows, recomputes the projection, sets the expected receipt `received`, and audits all of it in one transaction.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract of the closing command (merged).
**Generator:** none.
**Files:** `core/purchasing/application/expected-receipt-close-rest.ts` (new), `core/purchasing/index.ts` (export), `core/purchasing/tests/integration/expected-receipt-close-rest.integration.spec.ts` (new).
**Copy this:** `core/purchasing/application/goods-receipt-discard.ts` for a short command with a version check, and `core/purchasing/application/expected-receipt-void.ts` for the locks and refusals on an expected receipt.

**Acceptance tests (integration)**
- TC1 Given an expected receipt with a confirmed part that kept 4 open, when a clerk with `purchasing.goods-receipt.save` closes the 4 as `claim` with a reason of the pack, then one closing row is stored with the decision, reason, business date and `needed_approval` false, the projection has still expected 0 and closed 4, and the expected receipt is `received`.
- TC2 Given a closing beyond the tolerance, when a person with the approve key who is not barred closes it, then the rows have `needed_approval` true; when a clerk without the key closes it, then it is refused and nothing is written.
- TC3 Given an expected receipt in status `draft`, `voided` or `received`, or one confirmed before this change, or one with no confirmed part, when the command runs, then it is refused naming `expectedReceiptId` (`nothingStillExpected` for the last three).
- TC4 Given an open draft goods receipt for the expected receipt, when the command runs, then it is refused with `expectedReceiptInUse`, and nothing is written.
- TC5 Given a stale `expectedVersion`, when the command runs, then it is refused with the version conflict.
- TC6 Given the same `commandId` and payload sent again, when the command runs, then the stored result comes back and no second row is written; the same `commandId` with another payload fails with `idempotency_conflict`.
- TC7 Given a closing that succeeds, when the row counts of the goods receipt, goods receipt line, discrepancy, waiting charge and order line tables are compared with before, then they are unchanged (R5, R9).
- TC8 Given an expected receipt of another branch, when the command runs, then it is "not found".
- TC9 Given a reason code that is not in the pack's list, when the command runs, then it is refused with `restReasonUnknown` and nothing is written.

**Out of scope:** The HTTP route (next task), screens, a reversal. Closing automatically after some days (Q3: none).
**Depends on:** RP19, RP3.
**Size:** about 300 lines.
**Recorded defaults:** The command is dated, like the confirm (`DatedCommandOptions`): the business date comes from the active branch (rule 4). The command locks the expected receipt row first, then checks for an open draft, as the void does. It sets the status through the same recompute function the confirm uses. The audit rows are one insert per closing row and one update of the expected receipt's status. A closing of an expected receipt that is on site at the gate is allowed: gate and purchasing share no table. No new permission key is created: the existing save and approve keys are used. The README and the AGENTS paragraph are written in the route task, which merges last.

## RP21: Route to close a rest
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**RBP reads before merge.** A new route with a permission.

**Why.** The command needs a route on the purchasing controller, with the key of the person who receives, and it must stay closed to supplier users (ADR-0031 D5: the access guard refuses supplier users on every route that is not a supplier-portal route).

**Goal:** `POST /v1/purchasing/expected-receipts/{expectedReceiptId}/close-rest` runs the command with the right key.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract of the closing command (merged): the path.
**Generator:** none.
**Files:** `core/purchasing/api/purchasing.controller.ts` (one route), `core/purchasing/tests/route-permissions.spec.ts`, `core/purchasing/tests/integration/expected-receipt-http.integration.spec.ts`, `core/purchasing/README.md` and `core/purchasing/AGENTS.md` (a paragraph on parts, "still expected" and closing a rest, and a troubleshooting row).
**Copy this:** the confirm and discard routes of `purchasing.controller.ts` (`runDatedCommand`) and the table of `route-permissions.spec.ts`.

**Acceptance tests (unit and integration)**
- TC1 Given the controller, when the required permission of the close route is read, then it is `purchasing.goods-receipt.save`.
- TC2 Given a body whose `expectedReceiptId` differs from the path's, when the route is called, then it is refused as a bad request, as the confirm route does.
- TC3 Given a signed-in clerk and a valid body, when the route is called, then it answers with the result of the command.
- TC4 Given a user without the key, when the route is called, then it answers 403.
- TC5 Given a supplier user whose role holds `purchasing.expected-receipt.edit`, when the route is called, then it is refused (the deny-by-default guard), even if the role were to hold the save key.
- TC6 Given an invalid body (decision `return`), when the route is called, then it answers 400 naming the field.

**Out of scope:** The command, screens.
**Depends on:** RP20.
**Size:** about 110 lines.
**Recorded defaults:** The route is on `PurchasingController` (the staff controller), not on the supplier-portal controller. No new permission key is created.

## RP22: The inbound stage `part_received`
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** R4: the stage `part_received` sits between `in_review` and `confirmed`: at least one goods receipt is confirmed, something is still expected, and no draft is open. With a draft open the stage is `unloading` or `in_review`, as for a first part. `confirmed` means nothing is still expected. Today the newest receipt is the first confirmed one and any confirmed receipt is the end.

**Goal:** The stage of an expected receipt, the board filter and the tiles follow R4.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract task for the stage (merged).
**Generator:** none.
**Files:** `core/purchasing/domain/inbound-stage.ts` (`newestReceipt`, `stageOf`), `core/purchasing/infra/read-stage-queries.ts` (`stageCondition`, `stillUnloading`, `newestDraftHasDiscrepancy`), `core/purchasing/infra/read-queries.ts` (the tile queries), `core/purchasing/application/read-board.ts` (`readReceivingFacts`), `core/purchasing/tests/inbound-stage.spec.ts`, `core/purchasing/tests/integration/inbound-in-review.integration.spec.ts`, `core/purchasing/tests/integration/purchasing-board.integration.spec.ts`.
**Copy this:** `core/purchasing/tests/inbound-stage.spec.ts` and `core/purchasing/tests/integration/inbound-in-review.integration.spec.ts`.

**Acceptance tests (unit and integration)**
- TC1 Given an expected receipt with one confirmed goods receipt and still expected 4 and no draft, when the board is read, then its stage is `part_received`, it is listed for the filter `part_received`, and it is not listed for `confirmed`.
- TC2 Given the same with a draft open and unloading not complete, when the board is read, then the stage is `unloading`; with the unloading completed, `in_review`.
- TC3 Given a confirmed goods receipt and nothing still expected, when the board is read, then the stage is `confirmed`.
- TC4 Given a delivery confirmed before this change (confirmed receipt, no projection rows), when the board is read, then its stage is `confirmed`, not `part_received`.
- TC5 Given an expected receipt whose only goods receipt is discarded, when the board is read, then its stage is `expected`, as today.
- TC6 Given the board row of a part-received delivery, when it is read, then `goodsReceiptId` and `goodsReceiptNumber` are those of the newest goods receipt that is not discarded.
- TC7 Given the tiles of the board summary, when they are read, then an open second draft counts in `unloading` or in the open goods receipts like any draft, and a `part_received` delivery counts in the active total.
- TC8 Given the History tab's filter `confirmed`, when it is read, then a part-received delivery is not in it.

**Out of scope:** The arrival figures (the next task), the fields still expected on the board row, screens, the stage on the supplier portal (ADR-0031 D6: it shows no "part received").
**Depends on:** RP10, RP2.
**Size:** about 280 lines.
**Recorded defaults:** The stage uses the newest draft when one is open, else the newest confirmed receipt (by confirm time, then id). "Something is still expected" is: a projection row of the expected receipt has a still-expected quantity above 0. A delivery with a confirmed receipt and no rows is a delivery from before this change and has nothing still expected. `isLate` already tests the stage `expected` only, so it does not change.

## RP23: Arrival figures count the packages of a part-received delivery
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** The arrival figures (`expectedNextSevenDays`, `atGateOrUnloading`, `receiptOpen`) count the declared packages of deliveries that are not confirmed yet. With parts, a delivery that has a confirmed part is still not finished: its second part may be at the gate or being unloaded, and the packages already received must not be counted again.

**Goal:** The arrival figures count, for a delivery with a confirmed part, only the packages still expected, and put them where the delivery is.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none new.
**Generator:** none.
**Files:** `core/purchasing/application/read-arrival-packages.ts` (`figureOf`), `core/purchasing/infra/arrival-package-queries.ts` (`findUnconfirmedReceipts`), `core/purchasing/tests/integration/arrival-packages.integration.spec.ts`.
**Copy this:** `core/purchasing/tests/integration/arrival-packages.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a `part_received` delivery with 4 packages still expected and no draft, when the arrival figures are read, then its packages are in no figure.
- TC2 Given a delivery whose second part is a draft being unloaded, when the arrival figures are read, then the 4 packages still expected count in `atGateOrUnloading`, not all declared packages.
- TC3 Given that second part with unloading complete, when they are read, then the 4 count in `receiptOpen`.
- TC4 Given a first part (no confirmed part), when they are read, then it counts as before.
- TC5 Given a delivery with nothing still expected, when they are read, then it is in no figure.

**Out of scope:** The stage logic (the task before), the board row, screens.
**Depends on:** RP22, RP15.
**Size:** about 150 lines.
**Recorded defaults:** The query that finds the deliveries not yet confirmed now takes a delivery that has a confirmed part and still expects something; the packages of such a delivery are the packages still expected (the packages task). A part-received delivery with no draft is in no figure, because it is neither at the gate nor in review.

## RP24: The board shows what is still expected, and since when
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** R5: nothing closes the rest by itself in this version, so the board shows since when it has been expected. The contract adds three fields to each row.

**Goal:** Each row of the inbound board carries the number of lines and packages still expected and the date since which something has been expected.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract task for the stage and the still-expected fields (merged).
**Generator:** none.
**Files:** `core/purchasing/application/read-board.ts`, `core/purchasing/infra/read-queries.ts` (one query by page of ids), `core/purchasing/tests/integration/board-summary-fields.integration.spec.ts`.
**Copy this:** `countDeclaredPackagesByType` in `core/purchasing/infra/read-queries.ts` (a count by id for the whole page) and `board-summary-fields.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a part-received delivery with 2 of 3 lines still expecting something and 4 packages not received, when the board is read, then its row has `stillExpectedLineCount` 2, `stillExpectedPackageCount` 4, and `stillExpectedSince` the business date of the part that kept it open.
- TC2 Given a delivery with nothing still expected, or one confirmed before this change, or one not yet received, when the board is read, then its fields are 0, 0 and null.
- TC3 Given a page of 50 rows, when the board is read, then the new fields are read in a fixed number of statements, not one per row (R23).
- TC4 Given a delivery whose second part is a draft being unloaded, when the board is read, then the row still shows what is still expected.
- TC5 Given a supplier or branch outside the caller's scope, when the board is read, then those rows are not read, as for the other board fields.

**Out of scope:** The stage logic (the task before this one), the screen.
**Depends on:** RP22, RP15, RP2.
**Size:** about 240 lines.
**Recorded defaults:** `stillExpectedSince` is the projection's `kept_open_since`, a business date. The package count is the number of declared packages still expected (the query of the package task), for lines that still expect something.

## RP25: Reads: the lines of an expected receipt show what is still expected, and a goods receipt judges its lines by the new rule
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** R3 and R6: the expected receipt's lines show what is declared and what is still expected, and a goods receipt line's tolerance check and the receipt's `needsApproval` must come from the same function the confirm uses, or the screen would ask for a second person the confirm does not. `goods_receipt_line` stores no tolerance result, so a posted receipt is re-read under the new rule: a packing list for 40 of an open 100, confirmed with approval under the old rule, reads `within` now. The tech lead records this in the ADR's consequences.

**Goal:** `readExpectedReceipt` fills `progress`, and `readGoodsReceipt` judges each line with the rule of R6.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract task for the stage and the still-expected fields (merged).
**Generator:** none.
**Files:** `core/purchasing/application/read-expected-receipt.ts`, `core/purchasing/application/read-goods-receipt.ts` (`toleranceView`, `needsApproval`), `core/purchasing/tests/integration/purchasing-reads.integration.spec.ts`.
**Copy this:** `toleranceView` in `read-goods-receipt.ts`.

**Acceptance tests (integration)**
- TC1 Given a part-received expected receipt, when it is read, then each line has `progress` with declared 86 and still expected 4, each with the line's unit.
- TC2 Given an expected receipt with no part, when it is read, then each line's `progress` has still expected equal to the declared quantity (computed, not stored); given one confirmed before this change, then still expected is 0.
- TC3 Given a goods receipt draft for the second part, when it is read, then its line has `expectedQuantity` 4.
- TC4 Given a draft that counts 82 with 4 kept open against 86 expected, when it is read, then `toleranceCheck.result` is `within` and `needsApproval` is false; given 70 counted, then `under` and true, the same as the confirm decides in the same case.
- TC5 Given a goods receipt confirmed before this change, when it is read, then it parses and its tolerance result is the one the new rule gives from the stored expected and open values.

**Out of scope:** Screens, the board.
**Depends on:** RP10, RP7, RP2.
**Size:** about 250 lines.
**Recorded defaults:** The progress of an expected receipt with no row is computed from the declared lines and whether a confirmed receipt exists (the same reader the draft uses), so the screen needs no second source. The goods receipt line's `expectedValue` and `openValue` as stored are the basis of its tolerance check; there is no column for an old result and none is added. The read has no `declaredQuantity`, and `progress` has no received or closed quantity: no screen shows them.

## RP26: Each goods receipt is matched to its own gate visit, and dock to stock uses it
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** R7: the time per stage and dock to stock are measured for each goods receipt. Dock to stock starts at the gate-in. The port `findGateArrivals` gives only the newest visit of an expected receipt, so once a second visit exists the gate-in is later than the first part's confirm and `dockToStockOf` leaves that part out (`left_out`), retroactively. The gate lane adds a read that gives every visit; this task adds the port for it in purchasing and the rule that matches a goods receipt to its own visit. R8 uses the same rule in the tasks after this one.

**Goal:** Purchasing has an optional port that gives every visit of each expected receipt, a pure rule that picks the visit of a goods receipt, and the dock-to-stock figure uses that visit.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `core/purchasing/domain/visit-of-receipt.ts` (new: `visitOfReceipt`), `core/purchasing/domain/index.ts`, `core/purchasing/application/ports.ts` (optional `findGateVisitsOfReceipts` and the type `GateVisit`), `core/purchasing/infra/measure-queries.ts` (the first unloading start of each goods receipt), `core/purchasing/application/read-receiving-measures.ts`, `core/purchasing/tests/visit-of-receipt.spec.ts` (new), `core/purchasing/tests/integration/receiving-measures.integration.spec.ts`, `core/purchasing/tests/integration/fake-gate.ts`.
**Copy this:** `core/purchasing/domain/dock-to-stock.ts` (a pure rule with a small state type) and the cases of `core/purchasing/tests/integration/receiving-measures.integration.spec.ts`.

**Acceptance tests (unit and integration)**
- TC1 Given two visits gated in at 08:00 and 14:00 and a goods receipt whose first unloading start is at 15:00, when `visitOfReceipt` is called, then it picks the 14:00 visit.
- TC2 Given the same visits and a goods receipt whose first unloading start is at 09:00, when it is called, then it picks the 08:00 visit.
- TC3 Given a goods receipt whose timer never started and that was confirmed at 15:30, when it is called, then it picks the latest visit gated in before 15:30.
- TC4 Given a goods receipt that started unloading before the first gate-in, when it is called, then it picks no visit.
- TC5 Given a gate-in at exactly the start instant, when it is called, then that visit counts.
- TC6 Given part 1 confirmed during visit 1 and a second visit gated in afterwards, when the receiving measures are read with the port wired, then part 1 is still measured from the first gate-in and part 2 from the second, and neither is `left_out`.
- TC7 Given the port is not wired, when the measures are read, then they are as before (newest visit only).
- TC8 Given a goods receipt with no matching visit, when the measures are read, then it is left out, as for a receipt with no visit today.

**Out of scope:** The gate read itself and the host line that wires it (other tasks). The waiting charge and the waiting status (the two tasks after this one).
**Depends on:** the gate task that adds findGateVisitsOfReceipts (W4 set).
**Size:** about 300 lines.
**Recorded defaults:** The port is optional, like `findReceiptReleases`, so a host that has not wired it keeps today's behaviour. The rule: the visit with the latest gate-in that is not after the anchor, the anchor being the goods receipt's first unloading start, or its confirm time when the timer never started. Visits arrive oldest first. A goods receipt with no expected receipt has no visit and no figure, as today.

## RP27: Host: wire the gate's read of every visit to purchasing
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** Purchasing never imports gate. The host gives it the read that the gate lane adds.

**Goal:** The API passes gate's `findGateVisitsOfReceipts` to purchasing's optional port.
**Module:** products/loomtiq/apps/api. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `products/loomtiq/apps/api/src/modules/ports.ts` (one import and one line beside `findGateArrivals`), `products/loomtiq/apps/api/src/modules/ports.spec.ts`.
**Copy this:** the line `findGateArrivals,` in `products/loomtiq/apps/api/src/modules/ports.ts` and its cases in `ports.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given the wired purchasing ports, when `findGateVisitsOfReceipts` is looked up, then it is the function exported by `@loomtiq/gate`.
- TC2 Given an expected receipt with two visits recorded through the gate's own tables, when the wired port is called with its id, then it answers both visits, oldest first, each with its gate-in, gate-out and expected receipt ids.

**Out of scope:** The gate function (the gate task) and the purchasing use of it (the task before this one).
**Depends on:** RP26, the gate task that adds findGateVisitsOfReceipts (W4 set).
**Size:** about 40 lines.
**Recorded defaults:** None beyond the line itself; the port stays optional in purchasing.

## RP28: The waiting charge of a later visit (R8)
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It changes what a waiting charge is.

**Why.** R8: the waiting time of a visit ends at the first unloading start after its own gate-in. Today it takes the earliest start of any goods receipt of the expected receipt (7 Dec, D6), so a second visit (the vehicle returns with the rest, D3) would count a start before its gate-in and get a waiting time of zero and no charge.

**Goal:** At confirm, the charge is worked out against the visit the confirming goods receipt belongs to, and waiting ends at the first unloading start at or after that visit's gate-in.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none.
**Generator:** none.
**Files:** `core/purchasing/domain/waiting-charge.ts` (`firstUnloadingStart` takes a not-before instant), `core/purchasing/infra/waiting-charge-repository.ts` (`findVisitUnloadingEvents`), `core/purchasing/application/waiting-charge-record.ts` (`findChargeInputs`), `core/purchasing/tests/waiting-charge.spec.ts`, `core/purchasing/tests/integration/waiting-charge.integration.spec.ts`.
**Copy this:** the cases already in `core/purchasing/tests/integration/waiting-charge.integration.spec.ts` (first visit), and `core/purchasing/tests/integration/fake-gate.ts` for visits.

**Acceptance tests (unit and integration)**
- TC1 Given a first visit gated in at 08:00 whose goods receipt started unloading at 09:00, when the goods receipt is confirmed, then the waiting is 60 minutes and the charge is as today.
- TC2 Given a second visit of the same expected receipt gated in at 14:00 after the first visit left, and a second goods receipt that starts unloading at 15:00, when it is confirmed, then the waiting is 60 minutes (not zero), a charge row is recorded for the second visit, and the first visit's charge row is untouched.
- TC3 Given a visit whose expected receipts have no unloading start at or after its gate-in, when the goods receipt is confirmed, then no charge row is written, as today.
- TC4 Given a visit with two expected receipts, when the charge is worked out, then the earliest start at or after the gate-in across them is used, as today.
- TC5 Given a start before the gate-in (a clock mismatch), when the charge is worked out, then it is ignored: it neither shortens the waiting to zero nor makes it negative.
- TC6 Given the pure function with the events of both parts and the gate-in of visit 1, when it is called, then it ignores part 2's later start and gives part 1's own first start.
- TC7 Given a host that has not wired the visits port, when a goods receipt is confirmed, then the charge is worked out against the newest visit, as today.

**Out of scope:** The live waiting status read (the next task), the gate's tables, paused time, the debit note, who owes whom (7 Dec, D10), time held on a gate stop (25 Dec, G2).
**Depends on:** RP26.
**Size:** about 260 lines.
**Recorded defaults:** The visit of the confirming goods receipt is found with `visitOfReceipt` (the matching task); the not-before instant is that visit's gate-in. A start exactly at the gate-in counts. The charge row stays one per visit (unique on the visit), and the receipt it names is the first one confirmed during that visit.

## RP29: The waiting status of a later visit
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Independent review, and RBP reads before merge.** It changes what the gate and receiving screens say about a charge so far.

**Why.** The waiting status read says a visit is `unloaded` as soon as the expected receipt has any confirmed goods receipt, and ends waiting at the earliest start of any receipt. For a second visit it would say `unloaded` the moment it is let in. The amendment of 7 Dec (D8) says one pure function serves both the charge and the status, so the status must use the same rule as the charge.

**Goal:** The waiting status of the newest visit ends waiting at the first unloading start at or after its gate-in and reaches `unloaded` only through goods receipts confirmed after that gate-in.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** none (the shape of the waiting status does not change).
**Generator:** none.
**Files:** `core/purchasing/domain/waiting-charge.ts` (`waitingPhase`), `core/purchasing/infra/read-waiting-queries.ts` (`findFirstUnloadingStarts`, `findConfirmedExpectedReceiptIds`), `core/purchasing/application/read-waiting-status.ts`, `core/purchasing/tests/waiting-status.spec.ts`, `core/purchasing/tests/integration/waiting-status.integration.spec.ts`.
**Copy this:** the cases already in `core/purchasing/tests/integration/waiting-status.integration.spec.ts` (first visit).

**Acceptance tests (unit and integration)**
- TC1 Given a second visit gated in at 14:00 with unloading not yet started, when the waiting status is read at 14:30, then the phase is `waiting` and the waiting time is 30 minutes, not `unloaded`.
- TC2 Given the second visit with unloading started and its goods receipt not confirmed, when the status is read, then the phase is `unloading`.
- TC3 Given that goods receipt is confirmed after the gate-in, when the status is read, then the phase is `unloaded`.
- TC4 Given a goods receipt confirmed before the gate-in of the newest visit, when the status is read, then it does not make the phase `unloaded`.
- TC5 Given a first visit with its start and confirm after its gate-in, when the status is read, then it reads as today.
- TC6 Given a start before the gate-in, when the status is read, then it is ignored.
- TC7 Given the confirm and the status read on the same facts, when each takes its first start, then both get the same instant (one function).

**Out of scope:** The status of an older visit: the read takes expected receipt ids and gives the newest visit only, by design. The charge (the task before).
**Depends on:** RP28.
**Size:** about 200 lines.
**Recorded defaults:** A goods receipt counts for the phase `unloaded` only when its `confirmed_at` is at or after the visit's gate-in.

## RP30: Screens' API clients, error words and the body of a closing
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** The screens of this amendment talk to the server through the module's API clients: one for the HTTP routes and one in memory for stories and specs. They need the call that closes a rest, and the in-memory one must behave like the server for a second part, or the stories show states the server cannot produce.

**Goal:** `PurchasingApi` has `closeExpectedReceiptRest`, the HTTP client calls the route, and the in-memory client keeps what is still expected across parts.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** the contracts for the closing command, the stage and the still-expected fields (merged).
**Generator:** none.
**Files:** `core/purchasing/ui/purchasing-read-api.ts` (the interface: `closeExpectedReceiptRest`, `restClosureReasons`), `core/purchasing/ui/http-purchasing-api.ts`, `core/purchasing/ui/memory-purchasing-api.ts`, `core/purchasing/ui/memory-receiving-helpers.ts` (still expected, kept open), `core/purchasing/ui/close-rest-logic.ts` (new: the lines and the body of the command), `core/purchasing/ui/purchasing-error-messages.ts`, `platform/i18n/src/en.ts` (the error words), `core/purchasing/ui/purchasing-sample.ts` (a part-received delivery), `core/purchasing/ui/http-purchasing-api.spec.ts`, `core/purchasing/ui/memory-purchasing-read-api.spec.ts`, `core/purchasing/ui/memory-receiving-helpers.spec.ts`, `core/purchasing/ui/close-rest-logic.spec.ts` (new), `core/purchasing/ui/purchasing-error-messages.spec.ts`.
**Copy this:** `discardGoodsReceiptDraft` in `http-purchasing-api.ts` and in `memory-purchasing-api.ts`.

**Acceptance tests (unit)**
- TC1 Given the HTTP client, when `closeExpectedReceiptRest` is called, then it posts to `/v1/purchasing/expected-receipts/{id}/close-rest` with the body and parses the result.
- TC2 Given a refusal such as `approval_required`, when the call is made, then it rejects with the refusal's code and message, as the other commands do.
- TC3 Given the in-memory client with a draft that counts 82 of 86 and a `keep_open` short of 4, when it is confirmed, then the expected receipt's stage is `part_received` and its line has still expected 4.
- TC4 Given that state, when the rest is closed, then the stage is `confirmed` and still expected is 0.
- TC5 Given a second draft for that expected receipt, when it is built in memory, then its line's expected quantity is 4.
- TC6 Given the in-memory read of a board row, when it is parsed, then the three still-expected fields are filled for a part-received delivery and default for the others.
- TC7 Given the HTTP client, when `restClosureReasons` is called, then it reads `/v1/purchasing/rest-closure-reasons` and gives the codes with their labels.
- TC8 Given each of the refusals `approval_required`, `same_person_approval`, `rest_does_not_match`, `rest_reason_unknown`, `nothing_still_expected` and `expected_receipt_in_use`, when its message is looked up, then it has a catalogue word.
- TC9 Given still-expected lines of 4 and 2, when the body of the closing is built with a decision and a reason for each, then it carries each line's id and its full still-expected quantity, and a new `commandId` for the intent; a rebuilt body for the same intent carries the same `commandId`.

**Out of scope:** Screens. Tolerance in the in-memory client beyond the rule it already shares with the receiving page.
**Depends on:** RP21, RP25, RP16.
**Size:** about 380 lines.
**Recorded defaults:** The in-memory client refuses a closing that does not match the lines with `rest_does_not_match`, and one beyond the tolerance by a user it is told holds no approve key with `approval_required`, so a story can show both messages. The UI project cannot import the server's domain code, so the in-memory fold and tolerance are small copies that the receiving page task checks against the server's case table.

## RP31: Receiving page: the next part starts from what is still expected, and the screen judges a line by the new rule
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.** The screen is the receiving screen of `design/screens/GRN-Receiving.dc.html`; only the starting quantities and the live judgement change. It uses `@loomtiq/ui` only.

**Why.** R3: a new draft is compared with what is still expected, not with the declared quantity. R6: the lower limit is judged against what is still expected, a quantity kept open counts as arrived, the upper limit is judged against the order line's open quantity. The server does both when the draft is saved and confirmed, but the screen builds its first lines itself from the declared quantities and judges each edit itself with `toleranceResult(openQuantity, counted)` (`ui/receiving-tolerance.ts`), and `receiving-steps.ts` blocks the step for a line that is not `within` and has no discrepancy. Left alone, a packing list for 40 of an open 100 shows "under" and a part of 82 with 4 kept open shows "under", and the clerk is forced to add discrepancies the server does not ask for.

**Goal:** The lines of a new draft start from the still-expected quantity, a line with nothing still expected is not drawn, and the screen's own judgement of a line follows the rule of R6.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** the contract task for the still-expected fields (merged): `progress` on an expected receipt line.
**Generator:** none.
**Files:** `core/purchasing/ui/receiving-draft.ts` (`linesFromExpected`, `withTolerance`), `core/purchasing/ui/receiving-tolerance.ts` (the screen's mirror of the server rule), `core/purchasing/ui/receiving-steps.ts`, `core/purchasing/ui/memory-receiving-helpers.ts` (the in-memory server's judgement), `core/purchasing/ui/purchasing-receiving-sample.ts` (a part-received expected receipt), `core/purchasing/ui/receiving-draft.spec.ts`, `core/purchasing/ui/memory-receiving-helpers.spec.ts`, `core/purchasing/ui/receiving-steps.spec.ts`.
**Copy this:** `linesFromExpected` and its cases in `core/purchasing/ui/receiving-draft.spec.ts`.

**Acceptance tests (unit)**
- TC1 Given an expected receipt read whose line has `progress` with declared 86 and still expected 4, when the screen builds the lines of a new draft, then the line's expected quantity is 4 and its counted value starts at 4.
- TC2 Given a line whose `progress.stillExpected` is 0, when the lines are built, then no line is built for it.
- TC3 Given an expected receipt with no part (still expected equals declared), when the lines are built, then they are built exactly as today.
- TC4 Given a read from an older server (no `progress`), when the lines are built, then they are built from `quantity` as today.
- TC5 Given an open draft read back, when it is applied, then the saved quantities are kept, as today.
- TC6 Given a packing list that expects 40 of an order line open 100, when 40 are counted, then the line is `within` and the step is not blocked.
- TC7 Given still expected 86, when 82 are counted and a `short` of 4 is decided "Keep open", then the line is `within`; when 70 are counted with no kept quantity, then it is `under`; when the kept row is changed to "Claim from supplier" and 80 are counted, then the line is `under`.
- TC8 Given 106 counted against an order line open 100 and a packing list expecting 40, when the line is judged, then it is `over`; given 104, then `within`.
- TC9 Given a draft with no expected receipt, when a count is edited, then the line is judged against the order line's open quantity as today.
- TC10 Given the table of cases of the server's tolerance rule (the same numbers as its unit test), when each is run through the screen's mirror and through the in-memory server, then all three agree.
- TC11 Given a draft built for a second part, when it is saved, then the command carries the counted quantities and no declared quantity (the server compares with what is still expected).

**Out of scope:** Showing the declared quantity beside the expected one, the review page's decisions (the next tasks), the board. The server's `toleranceCheck` and `needsApproval` still decide at save and confirm.
**Depends on:** RP30, RP25, RP7.
**Size:** about 300 lines.
**Recorded defaults:** The screen cannot import the domain function (the UI project imports no server code), so its mirror is checked against the server's case table (TC10), as `receiving-tolerance.ts` already is today. A line with nothing still expected is left out, because every count on it would be excess. Order against other work: RC10 changes the receiving page, and this task comes before the review-page tasks, which also change `receiving-draft.ts`; the later one rebases.

## RP32: Review screen: the decision "Keep open" on a short row
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.** The screen follows `design/screens/GRN-Confirm.dc.html` (the table of discrepancies with the decision "Keep open"). It uses `@loomtiq/ui` only and the tokens of `platform/ui/DESIGN.md`.

**Why.** R2 and Q5: a short row can be decided "Keep open", and the screen's word is "Still expected", not the mockup's "backorder", which is a sales word. It is offered for `short` only and only when the goods receipt has an expected receipt. Without it a clerk cannot confirm a part.

**Goal:** The decision list of a short row on the review page offers "Keep open", the line shows it, and a draft with it is sent and read back.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** the contract for `keep_open` (merged).
**Generator:** none.
**Files:** `core/purchasing/ui/review-decision-rows.ts` (`decisionsFor`, the `DiscrepancyDisposition` type), `core/purchasing/ui/review-decisions-card.tsx`, `core/purchasing/ui/review-decision-row-views.tsx`, `core/purchasing/ui/receiving-line-cells.tsx` (`dispositionWords`), `core/purchasing/ui/receiving-draft.ts`, `platform/i18n/src/en.ts` (`purchasing.receiving.disposition.keep_open`: "Keep open (still expected)"), their specs and `core/purchasing/ui/receiving-screen.stories.tsx`.
**Copy this:** how `inspect` is offered and worded in `review-decision-rows.ts` and `receiving-line-cells.tsx`.

**Acceptance tests (unit, with the kit's component tests)**
- TC1 Given a `short` discrepancy on a goods receipt that has an expected receipt, when the decisions are listed, then "Keep open" is in the list after "Claim from supplier", "Allow", "Send to inspection" and "Return".
- TC2 Given an `excess`, `damaged` or `wrong_item` discrepancy, or a goods receipt with no expected receipt, when the decisions are listed, then "Keep open" is not offered.
- TC3 Given a short row decided "Keep open", when the draft is built for saving, then the discrepancy is sent with the disposition `keep_open`; when the goods receipt is read back, then the row shows "Keep open (still expected)".
- TC4 Given the "Apply to selected" bar, when "Keep open" is chosen for a selection that holds an excess row, then the excess row is left as it was and the short rows change.
- TC5 Given a row decided "Keep open", when it is drawn, then the word is in the row's text, not only a colour (accessibility).
- TC6 Given an unresolved count short of the expected quantity with no discrepancy, when the page is drawn, then the screen still asks for a decision as today.
- TC7 Given still expected 86, 80 counted and a short of 6 decided "Keep open" for 4 and "Claim from supplier" for 2, when the line is judged, then it is `within`; when the "Keep open" row is changed to "Claim from supplier", then the line is `under` and shows that a second person is needed.

**Out of scope:** The "Full GRN" and "Partial GRN" choice (next task), the discrepancy form for new rows (it keeps its four decisions; "Keep open" is chosen on the review rows), approvals ("Approve and confirm" is W1).
**Depends on:** RP30, RP31, RP2, RC3.
**Size:** about 280 lines.
**Recorded defaults:** The screen's `DiscrepancyDisposition` type is the five decisions; the form's list stays the four of `discrepancyDispositions`. "Keep open" is never the default decision. The screen decides what to offer from the facts the read gives (kind and whether there is an expected receipt); when a decision changes it re-judges the line with the receiving page's mirror of the server rule, and the server decides at confirm. Order against other work: RC3, RC11 and RC12 change the review page too; the later one rebases. The receiving page task comes first, because both change `receiving-draft.ts`.

## RP33: Review screen: turn on the "Partial GRN" tile
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.** The screen follows `design/screens/GRN-Confirm.dc.html` ("How to confirm"). It uses `@loomtiq/ui` only.

**Why.** R2: "Partial GRN" on the page sets every shortage to `keep_open`, and "Full GRN" leaves none. The review page already has the two tiles (`ConfirmMode = 'full' | 'partial'` in `review-confirm-cards.tsx`, drawn with `ChoiceTiles`), and the "Partial" tile is turned off with the reason "Not available yet: partial receipts and backorders are not set up" (`purchasing.review.confirm.partialReason`). The word "backorder" is a sales word; the screen says "still expected" (Q5). This task turns the tile on; it builds no new card.

**Goal:** The "Partial GRN" tile works, rewrites every short row's decision, and the effect list says what stays expected.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** none new.
**Generator:** none.
**Files:** `core/purchasing/ui/review-confirm-cards.tsx` (`ConfirmMode`, the tiles), `core/purchasing/ui/review-decision-rows.ts` (`withEveryShort`), `core/purchasing/ui/review-effects.ts` (a `stillExpected` effect), `platform/i18n/src/en.ts` (the existing keys `purchasing.review.confirm.partial` and `purchasing.review.confirm.partialReason` get new words without "backorder"; new `purchasing.review.effect.stillExpected`), their specs and stories.
**Copy this:** the existing tiles in `core/purchasing/ui/review-confirm-cards.tsx` and `confirmEffects` in `core/purchasing/ui/review-effects.ts`.

**Acceptance tests (unit, with the kit's component tests)**
- TC1 Given a goods receipt with an expected receipt and at least one short discrepancy, when the page is drawn, then both tiles are on: "Full GRN: the expected receipt is closed, missing goods become a claim" and "Partial GRN: confirm what arrived now, keep the rest still expected".
- TC2 Given a goods receipt with no expected receipt, or no short discrepancy, when the page is drawn, then the "Partial GRN" tile stays turned off and says that a partial receipt needs an expected receipt and a shortage; the word "backorder" appears nowhere on the page.
- TC3 Given "Partial GRN" is chosen, when the decisions are read, then every short discrepancy has the decision "Keep open", and excess, damaged and wrong-item rows are left as they were.
- TC4 Given "Full GRN" is chosen, when the decisions are read, then every short discrepancy that was "Keep open" has "Claim from supplier", and the others are left as they were.
- TC5 Given the decisions were set one by one so that only some shorts are "Keep open", when the page is drawn, then neither tile is selected and the page says "Decided line by line".
- TC6 Given at least one "Keep open", when the effects list is drawn, then it has a line saying that the quantity stays expected on the expected receipt and the board shows it as part received.
- TC7 Given the tiles, when they are used with the keyboard, then they are reachable and chosen, and the selected one is marked by more than colour.
- TC8 Given the earlier case that the "Partial GRN" tile is turned off with its reason, when this task merges, then that case is replaced by TC1 and TC2.

**Out of scope:** The confirm button's wording and "Approve and confirm" (W1), the second person's trail, the server.
**Depends on:** RP32, RC3.
**Size:** about 260 lines.
**Recorded defaults:** The selected tile is derived from the decisions, never stored: "Partial" when every short is "Keep open", "Full" when none is, and neither otherwise. Choosing a tile only rewrites the decisions; the draft is saved as it is today. In `effectLabel`, the exhaustive `default: never` gets the new key in the same change. Order against other work: RC3 (which pinned the turned-off tile), RC11 and RC12 change the review page too; the later one rebases.

## RP34: Inbound board: the stage "Part received" and what is still expected
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.** The screen follows `design/screens/GRN-Inbound.dc.html` (stage chips, tabs, the table). It uses `@loomtiq/ui` only.

**Why.** R4 and R5: a delivery that is part received sits on the board between "In review" and "Confirmed", with since when something has been expected, because nothing closes the rest by itself. The row needs a way to receive the next part and, for the person who receives, to close the rest.

**Goal:** The board draws the stage, filters on it, shows what is still expected, and offers the two actions through handlers.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** the contract for the stage and the still-expected fields (merged).
**Generator:** none.
**Files:** `core/purchasing/ui/stage-chip.tsx` (tone and word), `core/purchasing/ui/inbound-filters.tsx`, `core/purchasing/ui/inbound-cells.tsx` (a still-expected cell), `core/purchasing/ui/inbound-table.tsx`, `core/purchasing/ui/inbound-row-action.tsx` (`onReceiveRest`, `onCloseRest`, and `onGateIn` for `part_received`), `platform/i18n/src/en.ts` (`purchasing.inbound.stillExpected`; `purchasing.row.action.receiveRest`; `purchasing.row.action.closeRest`), specs and `core/purchasing/ui/inbound-board.stories.tsx`.
**Copy this:** how `in_review` is drawn in `stage-chip.tsx` and `inbound-row-action.tsx`, and `inbound-tabs.spec.ts`.

**Acceptance tests (unit, with the kit's component tests)**
- TC1 Given a row at stage `part_received`, when the chip is drawn, then it says "Part received" in the warning tone, with the word and not only the colour.
- TC2 Given the board's tabs, which build their open stages from the contract list, when they are read, then the Active and Next 7 days tabs ask for `part_received` with the other open stages, the Stage filter offers "Part received" after "In review", and choosing it sends `stages=part_received`; the History tab still asks for `confirmed` only.
- TC3 Given a row with `stillExpectedLineCount` 2, `stillExpectedPackageCount` 4 and `stillExpectedSince` 2026-12-14, when the table is drawn, then it shows "Still expected: 4 packages in 2 lines, since 14 Dec" (date from the business date, with no time zone shift).
- TC4 Given a row with nothing still expected, when the table is drawn, then the cell is empty.
- TC5 Given a `part_received` row and a host that gives `onReceiveRest`, when the row is drawn, then its main link is "Receive the rest" and calls the handler with the expected receipt id; without the handler, the link is "View".
- TC6 Given a `part_received` row and a host that gives `onCloseRest`, when the row menu opens, then it has "Close the rest" and it calls the handler; without the handler, the item is not there.
- TC7 Given a `part_received` row and a host that gives `onGateIn`, when the row menu opens, then it has "Gate in" and it calls the handler with the expected receipt id, so a returning vehicle can be let in; without the handler, the item is not there.
- TC8 Given a `confirmed` row, when it is drawn, then it is drawn as before (no actions added).
- TC9 Given a board row from an older server (no new fields), when it is drawn, then it is drawn without error.

**Out of scope:** The dialog (next task), the web wiring, the summary tiles (they count by the server's rules).
**Depends on:** RP30, RP24, RP22.
**Size:** about 300 lines.
**Recorded defaults:** The word is "Part received" for the stage and "Still expected" for the quantity (Q5: never "backorder"). "Receive the rest" starts the next part on the same expected receipt. The close action is offered only when the host passes the handler, which the web does for users who hold the save key (the server checks the key again). Order against other work: RC12 and GP12 change the inbound board and its posting banner; the later one rebases.

## RP35: Dialog: close what is still expected
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.** The dialog has no mockup. It is built from the parts of the review page of `GRN-Confirm` (the decision selects and the note field) in the kit's `FormDialog`. It uses `@loomtiq/ui` only and follows `platform/ui/DESIGN.md` ("Lists, drawers and buttons").

**Why.** R5: a person closes the rest with a quantity, a decision (`accept` or `claim`) and a reason for each line. Beyond the tolerance a second person must close it; the screen shows the server's refusal and does not decide it.

**Goal:** A dialog lists the lines that still expect something, takes a decision and reason for each, closes the rest through the API, and shows the server's refusals in words.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** the contracts for the closing command and the read fields (merged).
**Generator:** none.
**Files:** `core/purchasing/ui/close-rest-dialog.tsx` (new), `core/purchasing/ui/index.ts`, `platform/i18n/src/en.ts` (`purchasing.closeRest.*`), `core/purchasing/ui/close-rest-dialog.spec.tsx` (new), `core/purchasing/ui/close-rest-dialog.stories.tsx` (new).
**Copy this:** `core/purchasing/ui/discrepancy-form.tsx` (a dialog with a reason select, a decision select and a note) and `core/purchasing/ui/purchasing-error-messages.ts`.

**Acceptance tests (unit, with the kit's component tests)**
- TC1 Given an expected receipt with two lines that still expect 4 and 2, when the dialog opens, then it lists both with their quantity as read-only text, the unit and the quantity declared; lines with nothing still expected are not listed.
- TC2 Given the dialog, when it is drawn, then each line has a decision select (Claim from supplier, Allow as is) and a reason select whose options are the `reasons` the host gives with their words, and a note field of at most 500 characters; "Close the rest" is disabled until every line has both.
- TC3 Given all lines are filled, when it is confirmed, then `closeExpectedReceiptRest` is called once with the body built by the closing logic and a new `commandId` for this intent; a retry after a lost answer sends the same `commandId`.
- TC4 Given the server refuses with `approval_required`, when the answer arrives, then the dialog stays open and says that a second person with the approval right must close it; with `same_person_approval`, that the person who confirmed or saved the part cannot close it.
- TC5 Given `rest_does_not_match` or `nothing_still_expected`, when the answer arrives, then the dialog says the quantities changed and offers to reload.
- TC6 Given success, when the answer arrives, then the dialog closes and calls `onClosed` with the new status.
- TC7 Given keyboard use, when the dialog opens, then focus starts on the first decision, Escape cancels, and the dialog's text names the expected receipt number.
- TC8 Given no reasons from the host, when the dialog opens, then it says that no reason is set up and "Close the rest" stays disabled.

**Out of scope:** Partial closing (the server closes the whole rest), the board and the web wiring, the closing logic and the error words (the clients task).
**Depends on:** RP30.
**Size:** about 260 lines.
**Recorded defaults:** The quantities are not editable: R5 closes what is still expected. The reasons are a prop; the host gives the pack's reasons from the read, with their words. The screen never works out whether a second person is needed. "Allow as is" is the word for `accept`, as on the review page.

## RP36: Web: the board actions and the reasons for closing a rest
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** The screens take their data and handlers from the web app. The board must open the next part for a `part_received` row, and open the closing dialog, with the reasons from the pack, for a person who may close it.

**Goal:** The inbound page passes `onReceiveRest` and `onCloseRest`, reads the pack's reasons, opens the dialog, and refreshes the board after a closing.
**Module:** products/loomtiq/apps/web. **Schema journal:** none.
**Contract:** none new.
**Generator:** none.
**Files:** `products/loomtiq/apps/web/src/modules/purchasing/inbound-page.tsx`, `products/loomtiq/apps/web/src/modules/purchasing/inbound-page-wiring.spec.tsx`.
**Copy this:** how `onGateIn` and `onOpenGatePass` are wired in `inbound-page.tsx` and tested in `inbound-page-wiring.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given a `part_received` row, when "Receive the rest" is used, then the app navigates to the receiving page of its expected receipt with no goods receipt named (`receivingAddress(expectedReceiptId, null)`).
- TC2 Given a user who holds `purchasing.goods-receipt.save`, when the row menu opens, then it has "Close the rest"; given a user without it, then not.
- TC3 Given "Close the rest", when the dialog opens, then its reasons are the ones the server's reasons read gave, with their words, and not the list of the receiving page.
- TC4 Given the dialog closes the rest, when it reports success, then the board is read again and the row is `confirmed`.
- TC5 Given the reasons read fails or gives no reason, when the dialog is opened, then it says that no reason is set up and "Close the rest" stays disabled.

**Out of scope:** The screens, the receiving page's own reasons (`receiving-reasons.ts` stays as it is: see the notes of this plan), the mobile app.
**Depends on:** RP34, RP35, RP31, RP21, RP18.
**Size:** about 130 lines.
**Recorded defaults:** The web adds no reason list of its own for closing a rest: the codes and words come from the pack through the read.

## RP37: Web gate page: a returning vehicle for a part-received delivery
Part of #1726 (ADR-0025, amendment of 25 Dec 2026: a delivery received in parts).

**Usual review.**

**Why.** R1 and R8 rest on the vehicle returning with the rest (7 Dec, D3: after gate-out an expected receipt may be named by a new visit). The gate page builds its picker for a vehicle at the gate from the board filtered on the stage `expected`, so a delivery in the stage `part_received` cannot be chosen there.

**Goal:** The gate-in picker offers deliveries that are expected and deliveries that are part received.
**Module:** products/loomtiq/apps/web. **Schema journal:** none.
**Contract:** the contract task for the stage (merged): the board query takes `stages`.
**Generator:** none.
**Files:** `products/loomtiq/apps/web/src/modules/gate/gate-page.tsx` (`useExpectedReceiptChoices`), `products/loomtiq/apps/web/src/modules/gate/gate-page.spec.tsx`.
**Copy this:** `useExpectedReceiptChoices` in `products/loomtiq/apps/web/src/modules/gate/gate-page.tsx` and its cases in `gate-page.spec.tsx`.

**Acceptance tests (unit)**
- TC1 Given the board has a part-received delivery, when the gate page loads its picker, then the board is asked for `stages` `expected` and `part_received`, and the delivery is in the picker.
- TC2 Given a delivery in the stage `expected`, when the picker loads, then it is in the picker as before.
- TC3 Given a delivery in the stage `unloading` or `confirmed`, when the picker loads, then it is not offered.
- TC4 Given the vehicle of a part-received delivery is taken in, when the gate page records the gate-in, then the visit is created for that expected receipt as for any other.

**Out of scope:** The gate module's own screens (core/gate), the board's row menu (the board task), gate-in rules of the gate lane.
**Depends on:** RP22.
**Size:** about 60 lines.
**Recorded defaults:** The picker's page size stays 50. The picker lists the number of the expected receipt as it does today, with no sign of the stage.

## SP1: Contract: the price of a line of a supplier's order
Part of the supplier portal, amendment of ADR-0031 of 26 Dec 2026: a supplier sees the prices of its own order lines.

**RBP reads before merge.** Every contract.

**Why.** The amendment says the supplier's order read gains the optional price of a line, with its currency, read-only; a line with no price shows none. The plan's contract task for a supplier's order (GP8) builds the lines without a price and tests that a price is dropped. This task adds the price after it, and replaces that test.

**Goal:** A line of a supplier's order read can carry a price with its currency and unit, and nothing else about money.
**Module:** core/contracts. **Schema journal:** none.
**Contract:** This task is the contract.
**Generator:** none.
**Files:** `core/contracts/src/supplier-portal.ts` (the line schema of the order read that the earlier task adds), `core/contracts/tests/supplier-portal.spec.ts`.
**Copy this:** `unitPrice: unitPriceSchema.nullable()` in `purchaseOrderLineSchema` of `core/contracts/src/purchasing-read.ts`.

**Acceptance tests (unit)**
- TC1 Given an order line read with `unitPrice` of 12.5 EUR per MTR, when it is parsed, then the price is kept with its currency and unit.
- TC2 Given a line with `unitPrice` null, when it is parsed, then the price is null.
- TC3 Given a line read with no `unitPrice` at all (an older server), when it is parsed, then the price is null.
- TC4 Given a price with a negative amount, a lower-case currency, or more than six decimals, when it is parsed, then it is refused naming the field.
- TC5 Given the order read, when the keys of the order, of a line and of a shipment of the home read are listed, then none is a total, a tax, a waiting charge or the price of another document.
- TC6 Given the earlier test "an order read that carries a price is parsed, the price is dropped", when this task merges, then it is removed: this task replaces it.

**Out of scope:** The server, the screen, the home read (`supplierPortalHomeSchema` and its order table carry no price), the upload template (it carries no price), accepting or rejecting an order because of its price.
**Depends on:** GP8.
**Size:** about 50 lines.
**Recorded defaults:** The field is `unitPrice`, the same name and shape as on the staff read (`amount`, `currency`, `unit`), nullable with a null default so an older server still parses. A price needs its currency and unit: there is no price without them (rule 3).

## SP2: A supplier reads the price of its own order lines
Part of the supplier portal, amendment of ADR-0031 of 26 Dec 2026: a supplier sees the prices of its own order lines.

**Independent review, and RBP reads before merge.** It lets a supplier session read a price; the review checks the supplier scope.

**Why.** The database already lets a supplier session read only that supplier's orders and their lines (ADR-0031 D4: `purchase_order` is `own`, `purchase_order_line` follows its order), so the price a supplier sees is one it agreed to. The read of the earlier task (GP9) selects the line's quantities; it must also select the price and give it in the contract's shape.

**Goal:** The supplier's order read fills `unitPrice` on each line that has one.
**Module:** core/purchasing. **Schema journal:** none.
**Contract:** the contract task for the price (merged).
**Generator:** none.
**Files:** `core/purchasing/application/read-supplier-order.ts` (the earlier task's file), `core/purchasing/infra/supplier-portal-queries.ts` (the lines query), `core/purchasing/tests/integration/supplier-order-price.integration.spec.ts` (new), `core/purchasing/README.md` (one line in the portal paragraph).
**Copy this:** `unitPrice` in `core/purchasing/application/read-purchase-order.ts` (priced only when both the amount and the currency are stored) and `core/purchasing/tests/integration/supplier-portal-home.integration.spec.ts`.

**Acceptance tests (integration)**
- TC1 Given a confirmed order of supplier S with a line stored with the price 12.500000 EUR per MTR, when a user of S reads it, then the line has `unitPrice` 12.500000 EUR per MTR as stored, the unit being the line's ordered unit.
- TC2 Given a line with no price, when the order is read, then `unitPrice` is null.
- TC3 Given a line stored with an amount and no currency (or the reverse), when the order is read, then `unitPrice` is null (never a half price).
- TC4 Given an order of another supplier, when a user of S reads it, then it is "not found" and no price (the scope of the earlier task still holds).
- TC5 Given the order has prices and a waiting term exists for S, when the order is read, then the answer holds no total, no tax and no waiting charge.
- TC6 Given a staff user, when the portal route is called, then it is refused as before.
- TC7 Given the home read of the same supplier, when it is read, then it carries no price.

**Out of scope:** The screen, any price on the home read, revisions and accepting an order (W2).
**Depends on:** GP9, SP1.
**Size:** about 150 lines.
**Recorded defaults:** The price is the order line's stored price, as the line is now. A later revision of the order is not in the portal in this version (D6), so the price shown is the current revision's. The read adds no query and no permission: the portal's key already allows the read.

## SP3: Supplier order page: the price column
Part of the supplier portal, amendment of ADR-0031 of 26 Dec 2026: a supplier sees the prices of its own order lines.

**Usual review.** The screen follows `design/screens/SUP-Home.dc.html` (the order lines table, column "Unit price"), as far as ADR-0031 D6 keeps it: no acceptance tabs, no other columns the amendment does not name. It uses `@loomtiq/ui` only.

**Why.** The amendment adds a price column to the order page. The order page itself (its lines and open quantities) is built by the earlier screen task (GP10) without prices.

**Goal:** The supplier's order page shows each line's unit price with its currency and unit, read-only, and nothing for a line with no price.
**Module:** core/purchasing (`ui/`). **Schema journal:** none.
**Contract:** the contract task for the price (merged).
**Generator:** none.
**Files:** `core/purchasing/ui/supplier-order-screen.tsx` (the earlier task's file), `core/purchasing/ui/supplier-portal-sample.ts`, `core/purchasing/ui/memory-supplier-portal-api.ts`, `platform/i18n/src/en.ts` (`purchasing.supplierPortal.order.unitPrice`: "Unit price"; `purchasing.supplierPortal.order.price`: "{amount} {currency} per {unit}"), `core/purchasing/ui/memory-supplier-portal-api.spec.ts`, a spec beside the screen.
**Copy this:** the line table of `core/purchasing/ui/purchase-order-detail.tsx` for the columns, and `waiting-panel.tsx` for how an amount and its currency are drawn as text.

**Acceptance tests (unit, with the kit's component tests)**
- TC1 Given an order whose line has `unitPrice` 12.500000 EUR per MTR, when the page is drawn, then it has a column "Unit price" and the cell reads "12.5 EUR per MTR" (zeros after the last significant decimal removed, never rounded to the currency's decimals).
- TC2 Given a line with no price, when the page is drawn, then its price cell has no text and the page shows no placeholder number.
- TC3 Given the page, when it is drawn, then it has no total row, no tax, and no price on the supplier's home orders table.
- TC4 Given the price cell, when it is drawn, then it is plain text, not an input, and has no edit action.
- TC5 Given an order of which no line has a price, when the page is drawn, then the column is still drawn with its header, so the layout does not move between orders.
- TC6 Given the in-memory client, when its sample order is read, then it has one priced line and one unpriced line, for stories.

**Out of scope:** Totals, taxes, the waiting charge, any price of another document, accepting or rejecting an order because of its price (D6: not in this version), the route (the earlier route task is unchanged).
**Depends on:** GP10, SP2.
**Size:** about 160 lines.
**Recorded defaults:** The text comes from the decimal string: no number type is used (rule 3). The unit price is shown with up to its six stored decimals, trailing zeros removed. The column header is "Unit price", as in the mockup.

## Notes for the tech lead
**Decisions the records do not state (one line each)**
- The contract keeps `discrepancyDispositions` at four values and adds `discrepancyDecisions` (five), so that the database CHECK built from the first list does not drift from the migrations before the schema turn, and a contract task can merge on its own (RP2, RP4). RP1 first makes the code that matches on a stage or a decision tolerant of a new value, so the contract task passes typecheck.
- The window between the contract and the checks: RP2 and RP4 merge back to back; RP12, RP13 and RP14 merge in one window; nothing is deployed between RP2 and RP14 (deploys are parked).
- The ADR names one migration; the code needs two turns. Turn 1 holds the decision CHECK, the widened document index and the closing table; turn 2 holds the projection table. Check, index and two tables with their policy files are about 800 lines with tests, so one turn would break the 400-line limit.
- Progress rows are written for every line of the expected receipt, not only the lines a part names, so "a confirmed receipt with no rows" means a delivery confirmed before this change. Such a delivery has no backfill, stays `submitted`, reads as nothing still expected, shows as `confirmed` and refuses a new draft; an open second draft of such a delivery is discarded by hand.
- The projection's scope is `follows expected_receipt` with `supplierWrites: 'none'` (not `closed`): the declared-quantity check runs under a supplier session at submit and must see the rest. The closing table is `closed`.
- "Received so far" is the counted quantity, not the accepted one. A shortage of a part that is not kept open is closed by that part, so "a goods receipt with no `keep_open` works as today" holds. The read carries only `declared` and `stillExpected`; no screen shows the received or closed quantities.
- Closing a rest must name every line that still expects something, each with its full still-expected quantity, and is refused while a draft is open. The closing row has `needed_approval` (a boolean), not a second user column: the approver is the row's creator.
- The barred set for closing beyond the tolerance (the tech lead's reading of D31 and R6): the confirmers (`updated_by` of the confirmed goods receipt) and the last savers (`last_saved_by`) of every part that kept this line's shortage open. Case: A saved, B confirmed, A closes beyond tolerance: refused. Case: two parts kept 20 and 15 open (A and B), a rest of 15 is closed: A and B are barred, a third person passes. The ADR text names only the confirmer of the part, in the singular.
- A draft against a delivery with nothing still expected (`received`, or confirmed before this change) is refused (`nothing_still_expected`). Today a second draft on a confirmed delivery is allowed and compared with the full declared quantity.
- The reasons of a closed rest come from a new pack topic `rest-closure` (apparel and paints, three neutral codes, words in each pack's catalogue); the server refuses a code that is not in the pack's list, and an edition with no file cannot close a rest.
- The visit of a goods receipt is the visit with the latest gate-in not after the receipt's first unloading start, or after its confirm when the timer never started. The port for every visit is optional in purchasing; without it everything works as today on the newest visit.
- The waiting status read still shows the newest visit only, by design; the charge at confirm uses the receipt's own visit.
- A posted goods receipt is re-read under the new tolerance rule: `goods_receipt_line` stores no tolerance result, so the old answer cannot be reproduced. A packing list for part of an order line that was confirmed with approval reads `within` now. The tech lead records this in the ADR's consequences.
- The screens judge a line with a mirror of the server rule (the UI project cannot import server code); the mirror is checked against the server's case table in RP31.
- A part-received delivery is never "late" and counts in no arrival figure unless a second part is a draft; then its packages still expected count where the draft is.
- Supplier price: the field is `unitPrice` with the staff read's shape; the server gives the stored string; the screen trims trailing zeros and does not round to the currency's decimals.
- Tags: everything of W20 is Phase 1; the price tasks are `Mockup` (W22). No task is `Next`: see below.
- No Phase 1 task depends on a `Mockup` task.

**Existing plan tasks that must change**
- GP8: remove AC2 and its test TC2 ("an order read that carries a price: the price is dropped"), the Goal's words "without prices" and the Out of scope line "Prices (W22)". SP1 replaces the test and adds the field.
- GP9: Out of scope "Prices" goes (SP2 reads them). GP10: Out of scope "Prices" goes (SP3 builds the column). GP11: Out of scope "Prices (W22)" goes; the route needs no other change.
- RC2 and RC8 keep their purchasing turns; RP4 and RP5 follow RC8. RC2 and #1554 change `goods-receipt-draft.ts` and `goods-receipt-confirm.ts` as RP12, RP13 and RP14 do: the later one rebases.
- RC3 pinned the "Partial GRN" tile as turned off with its reason (its AC4 and TC4); RP33 replaces that case. RC3, RC11 and RC12 change the review page, RC10 the receiving page, RC12 and GP12 the board: the later one rebases in each case.
- `design/mockup-flows-plan.md`: section 7 loses the rows W20 and W22 and section 5 gains RP1 to RP37 and SP1 to SP3; section 1 (the three texts of PR 1733: W4, W19 and W20 are answered), section 6 "Migrations" (two turns for a delivery received in parts, RP4 and RP5) and section 8, question 2 (prices: yes). `design/tasks/mockup-flows/waiting.md`: W20 and W22 are closed by the amendments.

**Migration turns of `core/purchasing` (one schema change at a time)**
- RC2 (0028), RC8 (0029 to 0031: the table, the row-level security, the party scope), then turn 1 (RP4): 0032 the CHECK, the index and the closing table, 0033 its row-level security, 0034 its party scope; turn 2 (RP5): 0035 the projection table, 0036 its row-level security, 0037 its party scope. The numbers are the next free ones at merge: they move if RC2 or RC8 take a different count.

**For the tech lead to correct in ADR-0025's amendment on parts**
- No goods-receipt reversal exists: `goodsReceiptStatuses` is `draft`, `confirmed`, `discarded`, there is no `ReverseGoodsReceipt` in the code or in any plan task, and ADR-0025 §5 and `purchasing-design.md` describe it only. Q7, and the "written at reversal" half of R3, have no caller and no task here; they apply when a goods-receipt reversal is designed. "Not reversed" in R3 reads "not discarded" until then. The projection recompute (RP10) and the package query (RP15) take a reversal into account only by being re-run after it.
- Gate gains a read of every visit (`findGateVisitsOfReceipts`, the gate lane's task): the amendment says dock to stock stays per goods receipt and that gate does not change, but `findGateArrivals` gives only the newest visit, so an earlier part drops out of dock to stock (`left_out`) once a second visit is gated in. RP26 and RP27 use the new read.
- The ADR names one migration and the code needs two turns (see above), and the discrepancy CHECK is a change it did not name.

**What has no task, and why**
- On time and in full (R7): no read uses them yet. The GRN-MIS tasks (W20, Next) must define them when their reads are written: on time is the first confirmed goods receipt's business date on or before the expected date, both business dates; in full is `received` with no shortage decided as `accept`, `claim` or `return`, at confirm or when the rest was closed, and open while something is still expected. The closing rows (RP4) and the `keep_open` decisions hold what they need. Discrepancies by reason must leave `keep_open` out of decided shortages.
- The time per stage and dock to stock per goods receipt: RP26 for dock to stock; the time per stage is unchanged.
- The hard-coded discrepancy reasons of the web app (`receiving-reasons.ts`, English words in code): ADR-0025 §7 says they come from the pack. A separate follow-up moves them to a pack topic as the closing reasons do (RP16 to RP18); it is not part of this set.
- A second vehicle on site together (Q1) and the receipt-level quality result (R9) are decided as "no change".
