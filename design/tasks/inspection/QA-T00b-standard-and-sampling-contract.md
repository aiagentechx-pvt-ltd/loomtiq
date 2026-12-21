# QA-T00b: Contract: inspection standard, characteristics, sampling plan, scoring-method reference

> **Superseded for Phase 1 by FPI-03 (#940)**, 21 Dec 2026 ([ADR-0026 amendment](../../decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)). Do not build from this draft. It stays as input for the later lane.

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when QA-T00 is merged.** Not on the screen path. **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: a **standard** says what to inspect (**characteristics**: a measured or judged thing with limits), how many units to sample (**sampling plan**) and how to judge (a **scoring method**, named by a key, with parameters). It is versioned: a published version never changes.

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | The schemas and commands to save a sampling plan, save and publish a standard |
| Contract | The schemas below |
| Generator | None |
| Copy this | QA-T00's `quality-request.ts` |
| Depends on | QA-T00 merged |
| Size | Medium: about 170 lines plus 150 of tests. **Stop rule: over 450 lines, stop.** |

## Where the scoring-method types go

The contract holds only the method's **key** (an open code string) and its **parameters** as data. The code that scores is domain code, not contract: `core/quality/domain/scoring/` holds the `ScoringMethod` type (`key`, `paramsSchema`, `scoreUnit`, `scoreLot`) and the `ScoringMethodRegistry`, exported from `core/quality/index.ts`. An edition module exports its method from its own `index.ts`, and the host registers it at start. That is a later task (QA-T02, pure domain). A standard that names a method nobody registered is refused when saved, with the key in the message (error `unknown_scoring_method`). The contract can't list edition methods, so the key is never an enum.

## The contract (draft)

File `core/contracts/src/quality-standard.ts`:

~~~ts
import { z } from 'zod';
import { code, commandId } from './inventory-commands';
import { quantitySchema, signedQuantitySchema } from './inventory-read';

/** The two methods core ships. An edition adds its own key; core never lists it. */
export const coreScoringMethodKeys = { characteristicLimits: 'characteristic_limits', acceptanceCount: 'acceptance_count' } as const;

export const characteristicValueTypes = ['decimal', 'text', 'boolean', 'choice'] as const;
export const characteristicLevels = ['unit', 'lot'] as const;
export const samplingMethods = ['all', 'fixed', 'percentage', 'acceptance_table'] as const;
export const samplingBases = ['handling_units', 'pieces'] as const;
export const standardLevels = ['lot', 'unit'] as const;
export const standardStatuses = ['draft', 'published', 'retired'] as const;

export const standardMessages = {
  decimalNeedsUnit: 'A decimal characteristic needs a unit.',
  planNeedsItsRule: 'The sampling method needs its own settings.',
  version: 'The version is a whole number from 1.',
  noStandard: 'No standard matches this item and supplier.',
} as const;

export const qualityStandardErrors = {
  noStandard: { code: 'no_standard', message: standardMessages.noStandard },
  unknownScoringMethod: { code: 'unknown_scoring_method', message: 'No scoring method is registered under this key.' },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, standardMessages.version);
const wholeNumber = z.number().int().min(0);
/** Limits are decimal strings. Whether min is below max needs decimal arithmetic, so the server checks it. */
const limit = signedQuantitySchema.shape.value.nullable();

export const characteristicSchema = z
  .object({
    code,
    /** A catalogue key for the label. */
    labelKey: z.string().min(1),
    valueType: z.enum(characteristicValueTypes),
    level: z.enum(characteristicLevels),
    unit: quantitySchema.shape.unit.nullable(),
    min: limit,
    max: limit,
    target: limit,
    tolerance: limit,
    required: z.boolean(),
    choices: z.array(code),
    /** Writes the measured value back to an inventory attribute when inventory is switched on. */
    attributeCode: code.nullable(),
  })
  .refine((characteristic) => characteristic.valueType !== 'decimal' || characteristic.unit !== null, {
    message: standardMessages.decimalNeedsUnit,
    path: ['unit'],
  });

const severityLimitSchema = z.object({ severityClass: code, acceptNumber: wholeNumber, rejectNumber: wholeNumber });

export const samplingBandSchema = z.object({
  lotSizeFrom: wholeNumber,
  lotSizeTo: wholeNumber.nullable(),
  sampleSize: wholeNumber,
  limits: z.array(severityLimitSchema),
});

const samplingPlanBody = {
  code,
  name: z.string().min(1),
  method: z.enum(samplingMethods),
  basis: z.enum(samplingBases),
  fixedCount: wholeNumber.nullable(),
  /** A decimal string: 10 means ten percent. Rounded up when sampling. */
  percent: quantitySchema.shape.value.nullable(),
  minimum: wholeNumber.nullable(),
  maximum: wholeNumber.nullable(),
  bands: z.array(samplingBandSchema),
};

const hasItsRule = (plan: { method: string; fixedCount: number | null; percent: string | null; bands: readonly unknown[] }) =>
  plan.method === 'all' ||
  (plan.method === 'fixed' && plan.fixedCount !== null) ||
  (plan.method === 'percentage' && plan.percent !== null) ||
  (plan.method === 'acceptance_table' && plan.bands.length > 0);

export const saveSamplingPlanSchema = z
  .object({ commandId, samplingPlanId: id.nullable(), expectedVersion: version.nullable(), ...samplingPlanBody })
  .refine(hasItsRule, { message: standardMessages.planNeedsItsRule, path: ['method'] });

/** Scope is the item and the supplier only. Item class waits for the item master (Q10). */
export const standardScopeSchema = z.object({ itemId: id.nullable(), supplierId: id.nullable() });

const standardBody = {
  name: z.string().min(1),
  scope: standardScopeSchema,
  level: z.enum(standardLevels),
  effectiveFrom: z.iso.date(),
  effectiveTo: z.iso.date().nullable(),
  characteristics: z.array(characteristicSchema).min(1),
  samplingPlanId: id,
  /** The key is any code; the method's own schema checks the parameters when the standard is saved. */
  scoringMethod: z.object({ key: code, params: z.record(z.string(), z.unknown()) }),
  turnaroundHours: z.number().int().min(1),
};

export const saveStandardDraftSchema = z.object({
  commandId,
  standardId: id.nullable(),
  expectedVersion: version.nullable(),
  ...standardBody,
});

/** Published by someone other than the last editor: a server rule. */
export const publishStandardSchema = z.object({ commandId, standardId: id, expectedVersion: version });

export const standardSchema = z.object({
  id,
  /** The published version number; 1 for the first. */
  standardVersion: version,
  version,
  status: z.enum(standardStatuses),
  ...standardBody,
});

export const standardResultSchema = z.object({ commandId, standardId: id, version, status: z.enum(standardStatuses) });

export type Characteristic = z.infer<typeof characteristicSchema>;
export type SaveSamplingPlanInput = z.infer<typeof saveSamplingPlanSchema>;
export type SaveStandardDraftInput = z.infer<typeof saveStandardDraftSchema>;
export type PublishStandardInput = z.infer<typeof publishStandardSchema>;
export type StandardData = z.infer<typeof standardSchema>;
export type StandardResult = z.infer<typeof standardResultSchema>;
~~~

**Permission keys named here:** `quality.standard.view / save / approve` (`approve` publishes).

## Acceptance criteria and checks

Name tests `QA-T00b TC<n>`.

- **AC1** *Given* a characteristic, *when* parsed, *then* a decimal one has a unit.
  - **TC1** (unit) A decimal characteristic with `unit: null` is rejected naming `unit`; a text one with null limits and no unit passes; a limit that is not a decimal string is rejected.
- **AC2** *Given* a sampling plan, *then* each method has its own settings.
  - **TC2** (unit) `fixed` with no `fixedCount`, `percentage` with no `percent`, and `acceptance_table` with no bands are each rejected; `all` with nothing else passes.
- **AC3** *Given* a standard, *then* the method is an open key and the scope has no industry or buyer.
  - **TC3** (unit) A standard whose method key is `custom_method` with any `params` passes. One with no characteristics, or with `turnaroundHours: 0`, is rejected. A standard with `scope: { itemId: null, supplierId: null }` passes.
- **AC4** *Given* publish, then it names the version it read.
  - **TC4** (unit) Publish without `expectedVersion` is rejected. A save of a change without a version is rejected only where the design says (this task: both fields may be null together for a new draft; one without the other is not checked in the contract).
- **AC5** The constants are neutral.
  - **TC5** (unit) `coreScoringMethodKeys` has exactly two keys; no exported constant in the file contains `four` or `point` (a string search over `Object.values`).
- **AC6** Checks: as QA-T00 AC5, with the word check on `quality-standard.ts`.

## Out of scope

Standard and plan list reads, `ResolveStandard`, `SampleSizePreview` (the standards screen task). The scoring code and registry (QA-T02). Item class and buyer in the scope (Q10). The decision table that picks a standard. Defect catalogue (pack data). Pack topics. Endpoint paths.

=====
