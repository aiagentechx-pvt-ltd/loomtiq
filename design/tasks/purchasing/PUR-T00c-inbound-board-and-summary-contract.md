# PUR-T00c: The inbound board contract grows: stages, search, an arrival window, more row fields and the tile counts

Drafted by the planner's assistant (4 Dec 2026). **Status: ready. The owner (CTO office) approved the contract on 4 Dec 2026.** **Same pull request as PUR-T07: this is the first commit, [PUR-T07](PUR-T07-inbound-board-backend.md) the second.** A contract change needs the owner's approval before anyone builds against it. Once it is approved and merged, PUR-T07 (backend) and PUR-T01d (screen) can start.

Plain words: the inbound board built in PUR-T01 shows what is coming in. The mockup (`design/screens/GRN-Inbound.dc.html`) also shows tiles with counts ("Expected today 14, 2 overdue"), tabs ("Active", "Next 7 days", "History"), a search box, the purchase order number, the package count with its word ("120 rolls"), the time receiving started, and a "late" flag. The current contract cannot carry any of that. This task changes the contract only: the zod schemas and their tests, in the style of the file that is already there.

| Field      | Value                                                                                                                                                                                                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Module     | `core/contracts` (`src/purchasing-read.ts`, `src/index.ts`, `tests/purchasing.spec.ts`). Allowed paths outside it, to keep the build green: see "Keeping the rest green"                                                                                                                      |
| Goal       | One reviewed contract that the backend (PUR-T07) and the screen (PUR-T01d) are both built against                                                                                                                                                                                             |
| Contract   | This task is the contract. It changes `inboundBoardQuerySchema` and `inboundBoardRowSchema`, and adds `inboundSummarySchema`. It does not change `inboundStages` (still four values), `inboundBoardPageSchema`'s shape, or any command contract                                               |
| Generator  | None                                                                                                                                                                                                                                                                                          |
| Copy this  | `inboundBoardQuerySchema` and `inboundBoardRowSchema` in the same file, and the tests `PUR-T00 TC5` in `core/contracts/tests/purchasing.spec.ts` (line 309 onward). Worklist counts in `core/contracts/src/quality-request.ts` (`worklistPageSchema.countsByState`) for how counts are shaped |
| Depends on | PUR-T00 (merged). The owner approved this contract on 4 Dec 2026                                                                                                                                                                                                                              |
| Size       | Small to medium: about 130 lines of schema and 150 lines of tests, plus the keep-green edits. **Stop rule: if the diff passes 350 lines, stop and tell the planner.**                                                                                                                         |

Read `platform/ui/DESIGN.md` first, as every task asks, although this task writes no screen. Rule 3 (exact numbers) and rule 4 (dates) decide most of the choices below.

## The change

All names below are exported from `src/purchasing-read.ts` and re-exported from `src/index.ts` (add them to the existing `purchasing-read` export block, in the same order style), each with its inferred type.

### 1. The query: `inboundBoardQuerySchema`

Keep every field it has. Add three, all optional:

| Field           | Type                                                                                                                  | Meaning                                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stages`        | `z.array(z.enum(inboundStages)).min(1)`, no duplicates, at most as many as there are stages                           | Several stages at once. "Active" is every stage except `confirmed`                                                                                                                                            |
| `search`        | `z.string().trim().min(1).max(purchasingLimits.searchLengthMax)`                                                      | Matches the expected receipt number (ASN, packing list), a purchase order number, the supplier's code or name, or the supplier document (invoice) reference. Add `searchLengthMax: 100` to `purchasingLimits` |
| `arrivalWindow` | `z.enum(inboundArrivalWindows)` with `inboundArrivalWindows = ['overdue', 'today', 'next_7_days'] as const`, exported | A window **relative to the branch's business date**, resolved on the server                                                                                                                                   |

Rules, as `.refine(...)` with messages in `purchasingMessages`, next to the existing `datesReversed`:

- `stage` and `stages` are not both given. `stage` stays as it is, for callers that already use it.
- `arrivalWindow` is not given together with `arrivalFrom` or `arrivalTo`.
- The existing reversed-dates rule stays.

**Why a window and not two dates (rule 4).** "Next 7 days" needs today's business date at the branch. The web app has no source for it (`products/loomtiq/apps/web/src/shell/build-info.ts` says "the business date waits for the API"), and it must not come from the browser clock. So the client sends a word and the server turns it into dates using the branch's business date. The meanings, which PUR-T07 implements and tests:

- `overdue`: expected arrival date is before the business date and the stage is `expected`.
- `today`: expected arrival date equals the business date.
- `next_7_days`: from the business date through six days after it, inclusive (7 calendar days including today). Decided by the planner (4 Dec): today through today+6.

### 2. The row: `inboundBoardRowSchema`

Keep every field and the "names at least one document" refine. Add:

| Field                  | Type                                          | Meaning                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `purchaseOrderNumbers` | `z.array(z.string())`                         | The numbers of the purchase orders the expected receipt's lines come from, each once, in line order. Empty for a goods receipt with no expected receipt                                                                                                                                                                                                                                                              |
| `packageCounts`        | `z.array(z.object({ typeKey: code, count }))` | The declared units counted by their type, such as 120 of type `roll`. One entry per type, so a mixed delivery shows each type. `typeKey` is the declared unit's `typeKey` (see `declaredUnitShape`); its word is the catalogue key `purchasing.packageType.<key>`; a key with no word shows the key, as the stage chip does (PUR-T01d; never from code, rule 8). The existing `declaredUnitCount` stays as the total |
| `receivingStartedAt`   | `z.iso.datetime().nullable()`                 | When receiving started: the start of the newest goods receipt that is not discarded, an instant in UTC. Null when none has started. It is not the vehicle's arrival: a true `arrivedAt` comes later with the gate module. Kept apart from `expectedArrivalDate`, which is a business date (rule 4). Never derive one from the other                                                                                  |
| `isLate`               | `z.boolean()`                                 | Decided by the server from the branch business date: the expected arrival date is before it and no receiving has started (stage `expected`). The screen never computes it                                                                                                                                                                                                                                            |

`count` and `code` are the helpers already in the file and in `inventory-commands`.

### 3. The tile counts: `inboundSummarySchema`

A new read for the tiles above the board. It is the whole branch, from the session, with no query. Path: add `inboundSummary: '/v1/purchasing/inbound-board/summary'` to `purchasingReadPaths`.

```
inboundSummarySchema = z.object({
  businessDate: date,                 // today at the branch, so the screen can show it
  expectedToday: count,
  overdue: count,
  unloading: count,
})
```

Each count is a whole number, never a quantity. `expectedToday` and `overdue` count expected receipts in stage `expected` as defined for the two windows above; `unloading` counts by stage. An unavailable count is a failed read, not a zero.

**Naming.** `design/purchasing-design.md` §7 already names `GET /v1/purchasing/inbound-summary (period)` for the MIS rates (on-time and in-full, unloading time, discrepancy percentage, open claims). This is a different, smaller read, so it has a different path. Decided by the planner (4 Dec): keep `/v1/purchasing/inbound-board/summary`; `inbound-summary` in §7 stays for the MIS rates.

Not in the summary, because the current stages cannot serve them: "At gate" and "Awaiting putaway" (the gate and put-away stages), "ERP posting issues" (connector status). They stay later (`design/purchasing-design.md` §9, last paragraph).

## Keeping the rest green

The row gains four required fields, so every producer and fixture of an `InboundBoardRow` must change in this pull request, or the typecheck and the existing tests fail. Find them with `git grep -n -E "InboundBoardRow|inboundBoardRowSchema|inboundBoardPageSchema|declaredUnitCount" -- core products ':!design'`. Known at drafting time:

- `core/purchasing/ui/purchasing-sample.ts` (sample rows) and the receiving sample;
- `core/purchasing/ui/memory-purchasing-read-api.ts`, `memory-purchasing-api.ts`;
- `products/loomtiq/apps/web/src/modules/purchasing/inbound-board.spec.tsx` (lines 108 and 132 build rows) and `products/loomtiq/apps/web/src/modules/slice-pages.spec.tsx` (line 330);
- `core/purchasing/application/read-board.ts` parses its answer with `inboundBoardPageSchema.parse(...)`, so it fails at run time until it supplies the new fields. **This task does not edit it, and no placeholder value (such as `isLate: false`) is ever written.** [PUR-T07](PUR-T07-inbound-board-backend.md) is the second commit of the same pull request and computes the real values, so the branch never has a commit where the backend and the contract disagree at merge. Commit 1 (this task) leaves `read-board.ts` untouched and its integration tests red only in the one commit; the pull request is merged as a whole. Say so on the issue.
- `core/purchasing/tests/integration/purchasing-reads.integration.spec.ts` is PUR-T07's, not this task's.

Sample rows: give a few rows a purchase order number, a package count of one and of two types, a receiving-start instant, and one late row, so PUR-T01d can show them. Neutral words only (rule 8): type keys `unit-a`-style or the keys already used in the receiving sample.

## Acceptance criteria and checks

Name each test after its case (`PUR-T00c TC1`), in `core/contracts/tests/purchasing.spec.ts`, next to the `PUR-T00 TC5` tests.

- **AC1** The query.
  - **TC1** `stages` accepts one to four stages, refuses an empty list, a repeated stage, and an unknown stage (`'at_gate'`).
  - **TC2** A query with both `stage` and `stages` is refused, and the message path names `stages`.
  - **TC3** `arrivalWindow` accepts each of the three words, refuses another word, and is refused together with `arrivalFrom` or with `arrivalTo`. A reversed `arrivalFrom` and `arrivalTo` is still refused.
  - **TC4** `search` is trimmed; an empty or all-space search is refused; one longer than the limit is refused.
- **AC2** The row.
  - **TC5** A row with the four new fields parses; the old fixture without them is refused.
  - **TC6** `packageCounts` refuses a negative or fractional count and an entry with no `typeKey`; an empty list parses. `receivingStartedAt` refuses a plain date and accepts null; `expectedArrivalDate` still refuses a datetime.
  - **TC7** The "names at least one document" rule still holds.
- **AC3** The summary.
  - **TC8** A summary parses; each count refuses a negative, a fraction and a string; a missing count is refused. `businessDate` refuses a datetime.
  - **TC9** `purchasingReadPaths.inboundSummary` is `/v1/purchasing/inbound-board/summary`, and every new name is exported from the package index (the existing export-surface checks pass).
- **AC4** Nothing else broke.
  - **TC10** (manual) The producers and fixtures listed above typecheck and their existing tests pass. Say which you ran.
- **AC5** Checks pass, run light and one at a time:
  - in `core/contracts`: `pnpm exec vitest run tests/purchasing.spec.ts`, then `nx run core-contracts:lint` and `:typecheck`;
  - `pnpm exec nx run core-purchasing:typecheck`, `pnpm exec nx run core-purchasing-ui:typecheck` and `pnpm exec nx run loomtiq-web:typecheck` (the contract marks almost every project as affected; don't run integration tests for all of them);
  - `pnpm exec vitest run src/modules/purchasing/inbound-board.spec.tsx` in `products/loomtiq/apps/web`;
  - the purchasing word check: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/purchasing core/contracts/src/purchasing-read.ts` prints nothing new (the mockup's "rolls" must not appear in code or samples);
  - `node tools/readability/check-baselines.mjs`.

## Out of scope

The backend that computes `isLate`, the windows, the counts and the search: [PUR-T07](PUR-T07-inbound-board-backend.md), the second commit of this pull request. The screen: tiles, tabs, search box, the new columns, "Late" markers (PUR-T01d). The HTTP client method for the summary (PUR-T01d). A category filter and an inspection column (the row has no item category and no inspection link yet). Anything about the gate and put-away stages, vehicle tracking and ETA, the ERP sync column, the dock schedule, weighbridge and sampling picks: they stay later. Changing any command contract. Changing `inboundStages`.

=====
