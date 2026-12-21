# QA-T00c: Contract: result capture, defects, finishing and override commands

> **Superseded for Phase 1 by FPI-04 (#941)**, 21 Dec 2026 ([ADR-0026 amendment](../../decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)). Do not build from this draft. It stays as input for the later lane.

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when QA-T00 is merged.** Not on the screen path. **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: an **inspection run** has **sample units** (a drum, a box, a counted piece). The inspector records a **result** per characteristic and **defects** per unit (a defect code, how many, how far). A mistake is **voided** with a reason, never deleted. Finishing a unit freezes it.

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | The capture commands, which work offline from a tablet, so each carries a device and sequence |
| Contract | The schemas below |
| Generator | None |
| Copy this | `inventory-commands.ts` (`commandEnvelope`: `commandId`, `businessDate`, `device`, `note`) |
| Depends on | QA-T00 merged |
| Size | Small to medium: about 110 lines plus 130 of tests. **Stop rule: over 450 lines, stop.** |

## The contract (draft)

File `core/contracts/src/quality-capture.ts`:

~~~ts
import { z } from 'zod';
import { code, commandEnvelope, commandId, positiveQuantity, reference } from './inventory-commands';
import { signedQuantitySchema } from './inventory-read';
~~~

`inspectionVerdicts` is defined in this file (below), and QA-T00d imports it from here, so the two files never import each other.

~~~ts
import { z } from 'zod';
import { code, commandEnvelope, positiveQuantity, reference } from './inventory-commands';
import { quantitySchema, signedQuantitySchema } from './inventory-read';
import { qualityLimits, qualityMessages } from './quality-request';

export const inspectionVerdicts = ['pass', 'within_tolerance', 'fail'] as const;
export const resultLineKinds = ['characteristic_result', 'defect'] as const;

export const captureLimits = { photosPerDefectMax: 10, defectCountMax: 10000 } as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const reason = z.string().trim().min(1, qualityMessages.reasonRequired).max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

export const startInspectionSchema = z.object({ ...commandEnvelope, requestId: id, expectedVersion: version });

/** One typed value per characteristic. A value outside its limits is stored as measured, never clamped. */
const resultValue = z.discriminatedUnion('valueType', [
  z.object({ valueType: z.literal('decimal'), value: signedQuantitySchema.shape.value, unit: quantitySchema.shape.unit }),
  z.object({ valueType: z.literal('text'), text: z.string().min(1) }),
  z.object({ valueType: z.literal('boolean'), flag: z.boolean() }),
  z.object({ valueType: z.literal('choice'), choice: code }),
]);

export const recordCharacteristicResultSchema = z.object({
  ...commandEnvelope,
  /** A sample unit, or null for a lot-level characteristic. */
  inspectionUnitId: id.nullable(),
  inspectionId: id,
  characteristicCode: code,
  result: resultValue,
});

export const recordDefectSchema = z.object({
  ...commandEnvelope,
  inspectionUnitId: id,
  defectCode: code,
  count: z.number().int().min(1).max(captureLimits.defectCountMax),
  /** How far the defect extends (a length, an area). Optional. */
  extent: positiveQuantity.nullable(),
  position: reference.nullable(),
  photoFileIds: z.array(id).max(captureLimits.photosPerDefectMax),
});

export const voidResultLineSchema = z.object({ ...commandEnvelope, lineKind: z.enum(resultLineKinds), lineId: id, reason });
export const finishUnitSchema = z.object({ ...commandEnvelope, inspectionUnitId: id });
export const finishInspectionSchema = z.object({ ...commandEnvelope, inspectionId: id });
/** Needs the inspection-approve permission. The old lines are voided, not deleted. */
export const reopenInspectionSchema = z.object({ ...commandEnvelope, inspectionId: id, reason });
/** Stored next to the computed result, never instead of it. Needs the inspection-approve permission. */
export const overrideLotResultSchema = z.object({
  ...commandEnvelope,
  requestId: id,
  verdict: z.enum(inspectionVerdicts),
  grade: code.nullable(),
  reason,
});

export const captureResultSchema = z.object({ commandId: commandEnvelope.commandId, lineId: id.nullable(), version });
~~~

**Permission keys named here:** `quality.inspection.view / save / edit / approve` (`approve` reopens and overrides). Which of save and edit records results and starts or finishes is the backend task's call, following quality-design §8.

## Acceptance criteria and checks

Name tests `QA-T00c TC<n>`.

- **AC1** *Given* a characteristic result, *when* parsed, *then* its value matches its type.
  - **TC1** (unit) A decimal result `{ valueType: 'decimal', value: "12.5", unit: "MMT" }` passes; a decimal with no unit, a boolean carrying `text`, and an unknown `valueType` are rejected. A decimal as a JavaScript number is rejected.
- **AC2** *Given* a defect, *then* count and photos are bounded.
  - **TC2** (unit) A count of 0 and of 10001 are rejected; 11 photos are rejected; a null extent passes; an extent of `"0"` is rejected.
- **AC3** *Given* the offline commands, *then* every one carries a command id, a business date and may carry a device and sequence.
  - **TC3** (unit) Each capture command is rejected without `commandId` and accepts `device: { deviceId, sequence: 1 }`; a sequence of 0 is rejected.
- **AC4** *Given* void, reopen and override, *then* each needs a reason.
  - **TC4** (unit) A blank reason is rejected for void, reopen and override; override takes `fail` with grade null and rejects `excellent`.
- **AC5** The constants are neutral.
  - **TC5** (unit) `inspectionVerdicts` is exactly pass, within_tolerance, fail.
- **AC6** Checks: as QA-T00 AC5, with the word check on `quality-capture.ts`.

## Out of scope

The run read (`InspectionRun`), the capture screens (generic or edition), the units list. The edition's capture (outside core). Endpoint paths. Scoring code (QA-T02).

=====
