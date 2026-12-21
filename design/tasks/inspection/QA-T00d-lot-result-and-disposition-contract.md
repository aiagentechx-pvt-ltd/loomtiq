# QA-T00d: Contract: lot result and disposition (with approval), and the lot result read

> **Superseded for Phase 1 by FPI-05 (#942)**, 21 Dec 2026 ([ADR-0026 amendment](../../decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)). Do not build from this draft. It stays as input for the later lane.

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when QA-T00 is merged, and QA-T00c (it defines `inspectionVerdicts`) or after changing the import as QA-T00c says. Decide the order with the planner; the screens (QA-T01b) need this task.** **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: the **lot result** is the computed verdict and grade for a whole lot, plus its units. A **disposition** is the decision: release, hold, reject, rework or use as is (a **concession**: failed but accepted by someone entitled). It may need **approval** by someone with the approve permission who is not the person who captured the results or submitted it (D31). When inventory is switched on, an approved disposition posts to it through a port; otherwise the decision is **recorded** and nothing else changes.

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | The disposition commands and states, and the lot result read (computed, override, per-unit, disposition) |
| Contract | The schemas below |
| Generator | None |
| Copy this | QA-T00's `quality-request.ts`, QA-T00c's `quality-capture.ts` |
| Depends on | QA-T00 merged; `inspectionVerdicts` from QA-T00c (or move that constant here if the planner prefers) |
| Size | Medium: about 190 lines plus 170 of tests. **Stop rule: over 450 lines, stop.** |

## The contract (draft)

File `core/contracts/src/quality-result.ts`:

~~~ts
import { z } from 'zod';
import { code, commandId, positiveQuantity, reference } from './inventory-commands';
import { quantitySchema, signedQuantitySchema } from './inventory-read';
import { inspectionVerdicts } from './quality-capture';
import { inspectionRequestStates, qualityLimits, qualityMessages } from './quality-request';

export const dispositionActions = ['release', 'hold', 'reject', 'rework', 'use_as_is'] as const;
/**
 * posted: the inventory movement is done. recorded: inventory is not switched on, so the decision is the end (Q11).
 * awaiting_approval only when a rule asks (a concession always does).
 */
export const dispositionStates = [
  'draft', 'submitted', 'awaiting_approval', 'approved', 'posting', 'posted', 'recorded', 'refused', 'cancelled',
] as const;
export const postingStates = ['not_applicable', 'pending', 'posted', 'failed'] as const;

export const dispositionMessages = {
  concessionNeeded: 'Using failed or doubtful material as it is needs a reason and who asked for it.',
  holdOnly: 'Only a hold can have a release-after time.',
} as const;

export const qualityDecisionErrors = {
  inspectionNotFinished: { code: 'inspection_not_finished', message: 'Finish every sample unit first.' },
  approvalRequired: { code: 'approval_required', message: 'Someone with the approve permission must do this.' },
  separationOfDuties: {
    code: 'separation_of_duties',
    message: 'The person who captured the results or submitted the decision cannot approve it.',
  },
  stockNotInHold: { code: 'stock_not_in_hold', message: 'The stock is no longer on hold, so it cannot be changed.' },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const person = z.object({ id, name: z.string() });
const namedRef = z.object({ id, code: z.string(), name: z.string() });
const variantRef = z.object({ id, code: z.string(), label: z.string() });
const reason = z.string().trim().min(1, qualityMessages.reasonRequired).max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

const dispositionLineInput = z
  .object({
    /** A unit label of the request, or null for a block of the lot's quantity. */
    unitLabel: reference.nullable(),
    quantity: positiveQuantity,
    action: z.enum(dispositionActions),
    /** From the pack. It says the stock status and reason when inventory is switched on. */
    reasonCode: code,
    /** An instant. Only a hold has one. */
    releaseAfter: z.iso.datetime().nullable(),
  })
  .refine((line) => line.releaseAfter === null || line.action === 'hold', {
    message: dispositionMessages.holdOnly,
    path: ['releaseAfter'],
  });

const concessionInput = z.object({ reason, askedBy: reference });

export const saveDispositionSchema = z
  .object({
    commandId,
    dispositionId: id.nullable(),
    expectedVersion: version.nullable(),
    requestId: id,
    lines: z.array(dispositionLineInput).min(1),
    concession: concessionInput.nullable(),
  })
  .refine((command) => command.lines.every((line) => line.action !== 'use_as_is') || command.concession !== null, {
    message: dispositionMessages.concessionNeeded,
    path: ['concession'],
  });

const dispositionStep = { commandId, dispositionId: id, expectedVersion: version };
export const submitDispositionSchema = z.object(dispositionStep);
export const approveDispositionSchema = z.object(dispositionStep);
export const refuseDispositionSchema = z.object({ ...dispositionStep, reason });
export const cancelDispositionSchema = z.object({ ...dispositionStep, reason });

export const dispositionResultSchema = z.object({ commandId, dispositionId: id, version, state: z.enum(dispositionStates) });

const measureSchema = z.object({
  code,
  value: signedQuantitySchema.shape.value,
  unit: quantitySchema.shape.unit.nullable(),
});

const scoreSchema = z.object({
  verdict: z.enum(inspectionVerdicts),
  grade: z.string().nullable(),
  measures: z.array(measureSchema),
  /** Which rule decided, with the value, so the screen can say why. */
  reasons: z.array(z.object({ rule: z.string(), value: z.string().nullable() })),
});

const unitResultSchema = z.object({
  unitId: id,
  label: z.string(),
  typeKey: z.string().nullable(),
  verdict: z.enum(inspectionVerdicts),
  grade: z.string().nullable(),
  measures: z.array(measureSchema),
  defectCounts: z.array(z.object({ severityClass: z.string(), count: z.number().int().min(0) })),
});

const dispositionLineSchema = z.object({
  unitLabel: z.string().nullable(),
  quantity: quantitySchema,
  action: z.enum(dispositionActions),
  reasonCode: z.string(),
  releaseAfter: z.iso.datetime().nullable(),
});

export const dispositionSchema = z.object({
  id,
  version,
  state: z.enum(dispositionStates),
  approvalRequired: z.boolean(),
  lines: z.array(dispositionLineSchema),
  concession: concessionInput.nullable(),
  submittedBy: person.nullable(),
  approvedBy: person.nullable(),
  refusalReason: z.string().nullable(),
  posting: z.object({
    state: z.enum(postingStates),
    movementId: id.nullable(),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
  }),
});

export const lotResultSchema = z.object({
  requestId: id,
  requestNumber: z.string(),
  requestState: z.enum(inspectionRequestStates),
  item: namedRef,
  variant: variantRef.nullable(),
  supplier: namedRef.nullable(),
  lot: z.object({ code: z.string(), quantity: quantitySchema }),
  standard: z.object({ id, name: z.string(), version: z.number().int().min(1) }),
  samplingPlan: z.object({ id, name: z.string() }),
  scoringMethod: z.object({ key: z.string(), version: z.number().int().min(1) }),
  computed: scoreSchema,
  override: z
    .object({ verdict: z.enum(inspectionVerdicts), grade: z.string().nullable(), reason: z.string(), by: person, at: z.iso.datetime() })
    .nullable(),
  units: z.array(unitResultSchema),
  disposition: dispositionSchema.nullable(),
});

export type SaveDispositionInput = z.infer<typeof saveDispositionSchema>;
export type SubmitDispositionInput = z.infer<typeof submitDispositionSchema>;
export type ApproveDispositionInput = z.infer<typeof approveDispositionSchema>;
export type RefuseDispositionInput = z.infer<typeof refuseDispositionSchema>;
export type CancelDispositionInput = z.infer<typeof cancelDispositionSchema>;
export type DispositionResult = z.infer<typeof dispositionResultSchema>;
export type DispositionData = z.infer<typeof dispositionSchema>;
export type LotResult = z.infer<typeof lotResultSchema>;
~~~

Also add `lotResult: '/v1/quality/lot-results/{requestId}'` to `qualityReadPaths` in `quality-request.ts`.

**Permission keys named here:** `quality.disposition.view / save / cancel / approve`.

## Acceptance criteria and checks

Name tests `QA-T00d TC<n>`.

- **AC1** *Given* a disposition save, *then* lines are checked and a concession is explained.
  - **TC1** (unit) A good save with a `release` line passes. No lines is rejected. A `release` line with `releaseAfter` set is rejected naming `releaseAfter`; a `hold` line with one passes.
  - **TC2** (unit) A `use_as_is` line with `concession: null` is rejected naming `concession`; with a reason and `askedBy` it passes.
- **AC2** *Given* the step commands, *then* each names the version it read.
  - **TC3** (unit) Submit, approve, refuse and cancel need `expectedVersion`; refuse and cancel need a reason; a version 7 `commandId` is required.
- **AC3** *Given* the lot result, *then* it carries computed and overridden results side by side.
  - **TC4** (unit) A result with `override: null` and one with an override both pass; an override with no reason is rejected; a measure value as a JavaScript number is rejected; an unknown verdict is rejected.
  - **TC5** (unit) A unit result with defect counts by severity passes; a lot result with a disposition in each of the nine states passes.
- **AC4** *Given* the posting block, *then* a decision with no inventory has a final state of its own.
  - **TC6** (unit) A disposition with `state: 'recorded'` and `posting.state: 'not_applicable'` passes; one with `state: 'posted'`, `posting.state: 'posted'` and a `movementId` passes; one with `posting.state: 'failed'` carries `errorCode` and `errorMessage`.
- **AC5** *Given* the error list, then it is unique and plain.
  - **TC7** (unit) The four codes are unique and lowercase with underscores.
- **AC6** Checks: as QA-T00 AC5, with the word check on `quality-result.ts`.

## Out of scope

Events (`quality.lot_result_recorded.v1` and `quality.disposition_posted.v1`, with the scorecard, QA-T00e; their names are Q11). Inventory's `dispositionId` on a status change (Q12). Which dispositions need approval (the server's rule table, Q11). The scoring code. The claim draft. Edition parts: grouping by shade-like attributes, four-point scores. Any inventory read (stock by state after the decision). Endpoint paths.

=====
