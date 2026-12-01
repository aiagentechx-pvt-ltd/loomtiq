# QA-T01b: The lot result and disposition screen, against an in-memory API

**Replaced for the demo slice by [the trimmed QA-T01b](../demo-slice/QA-T01b.md) (1 Dec 2026). This full version waits for QA-T00c and QA-T00d.**

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when QA-T01 and QA-T00d are merged. Q11 settles which dispositions need approval.** **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: the **lot result** is the verdict and grade of a whole lot, with its units. The **disposition** is the decision (release, hold, reject, rework, use as is). A **concession** (use as is, or release of a failed lot) needs approval from someone with the approve permission who did not capture or submit it. When inventory is on, an approved decision posts to it; otherwise it is **recorded**.

| Field | Value |
| --- | --- |
| Module | `core/quality/ui/` only. Allowed paths outside: the `quality.*` block in `en.ts`, `products/loomtiq/apps/web/src/modules/quality/lot-result.spec.tsx` (new) |
| Goal | A QA lead reads a lot's computed result and any override, sees each unit's verdict, drafts a disposition (whole lot or by unit), submits it, and where allowed approves or refuses it |
| Contract | QA-T00d, merged: `LotResult`, `DispositionData`, the five disposition command schemas, `dispositionResultSchema`, `qualityDecisionErrors`. Don't change it |
| Generator | None |
| Copy this | QA-T01's files; `core/inventory/ui/stock-detail.tsx` for sections; `core/org/ui/branch-form.tsx` for a small form |
| Depends on | QA-T01, QA-T00d (both on `main`) |
| Size | Medium to large: about 450 lines. **Stop rule: over 500 lines, stop and tell the planner** |

## What the screen does

- **Props only:** `LotResultScreen({ api, requestId, reasonOptions, canApprove })`. `reasonOptions` is `{ code, label, action? }` from the pack, given by the host; `canApprove` is the user's `quality.disposition.approve` right.
- **Summary:** request number, item, supplier, lot (code and quantity), the standard (name and version), the sampling plan, the scoring method key. Loading, failed and not-found states.
- **Result:** the computed verdict chip (pass, within tolerance, fail: a word, with a tone), grade, measures (decimal strings with units) and the reasons (rule and value). An override shows next to the computed result with its reason, who and when, never instead of it.
- **Units table:** label, type, verdict, grade, measures, defect counts by severity.
- **Disposition:** if none, a form: "Apply one decision to the whole lot" or a line per unit; each line has action, reason (from `reasonOptions`), release-after (only for hold). Choosing `use_as_is` shows the concession fields (reason, who asked). Buttons: Save draft, Submit. With a disposition: its state chip, lines, concession, and the posting block ("Recorded, not posted to stock", "Posted to stock", "Posting failed" with the error message). In `awaiting_approval` and with `canApprove`, Approve and Refuse (refuse asks for a reason).
- **Errors:** a structured error shows its message near the buttons: `inspection_not_finished`, `approval_required`, `separation_of_duties`, `stock_not_in_hold`, `idempotency_conflict`.

## The memory API

`MemoryQualityApi({ currentUserId, inventoryOn, sample? })` extends QA-T01's memory API with `lotResult(requestId)`, `saveDisposition`, `submitDisposition`, `approveDisposition`, `refuseDisposition`, `cancelDisposition`.
- **Approval rule (sample, Q11):** a disposition needs approval when any line is `use_as_is`, or when the lot's verdict is `fail` and a line is `release`. Otherwise Submit goes straight to `approved`.
- **Separation of duties (D31):** approving by the person who submitted, or who is the sample's capturer, fails with `separation_of_duties`; approving without `canApprove` fails with `approval_required`.
- **After approval:** with `inventoryOn` the state goes `approved` to `posting` to `posted` with a fake movement id; without it the state goes to `recorded` and posting is `not_applicable`.
- **Idempotency:** replay of a command with the same `commandId` returns the stored result; the same id with another body fails with `idempotency_conflict`.
- A lot whose request state is not `awaiting_decision` fails a save with `inspection_not_finished`.

## Files

Create under `core/quality/ui/`: `lot-result-screen.tsx` (+ `result-summary.tsx`, `unit-table.tsx`, `disposition-form.tsx`, `disposition-view.tsx`), `memory-quality-api.ts`, `quality-result-sample.ts`. Change: `quality-read-api.ts` (the new methods, in a second port if it grows past ten), `index.ts`, `en.ts` (same `quality.*` block), README glossary. Test: `lot-result.spec.tsx` in the web modules folder.

## Acceptance criteria and checks

Name tests `QA-T01b TC<n>`.

- **AC1** Reading the result.
  - **TC1** (spec) A lot with a computed `fail` and an override to `within_tolerance` shows both, the override with its reason; measures show as `12.500 MMT`, not numbers.
  - **TC2** (spec) The units table lists each unit with its verdict word and defect counts by severity.
- **AC2** Deciding without approval.
  - **TC3** (spec) A passed lot released as a whole: Save draft then Submit ends in "Recorded, not posted to stock" when inventory is off.
  - **TC4** (spec) The same with `inventoryOn` ends in "Posted to stock" and shows the movement.
- **AC3** Concession and approval.
  - **TC5** (spec) Choosing `use_as_is` shows the concession fields; Submit without them is blocked with the contract message.
  - **TC6** (spec) A submitted concession is "Awaiting approval". Approving as the submitter shows the `separation_of_duties` message; approving as another user with `canApprove` succeeds; without `canApprove` the Approve button is not offered and the API's `approval_required` message is shown if forced.
  - **TC7** (spec) Refuse asks for a reason and ends in "Refused".
- **AC4** Partial decisions.
  - **TC8** (spec) A decision with one unit held (with a release-after time) and the rest released saves as two lines; a release-after on a non-hold line is refused on the form.
- **AC5** Failures and states.
  - **TC9** (spec) An API whose `lotResult()` throws shows the error state; a missing request shows not found. A request not awaiting a decision shows `inspection_not_finished` when saving.
- **AC6** Accessible.
  - **TC10** (spec) `axe.run` finds no violations in the light and dark scheme with the disposition form open.
- **AC7** Neutral: the quality word check prints nothing.
- **AC8** Checks: as QA-T01 AC8, with the spec file `lot-result.spec.tsx`.

## Out of scope

The capture screens. Creating requests. The inventory read of stock after the decision. Claim draft. Edition parts (grouping, four-point). Real pack reasons. HTTP client and registration. Stories (Q13).
