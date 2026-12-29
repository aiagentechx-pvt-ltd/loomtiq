import { z } from 'zod';
import { code, commandId } from './inventory-commands';
import { quantitySchema } from './inventory-read';

/** all: every unit. fixed: a number of units. percentage: of the lot. acceptance_table: a row by lot size. */
export const samplingMethods = ['all', 'fixed', 'percentage', 'acceptance_table'] as const;
export const samplingBases = ['units', 'pieces'] as const;
export const samplingSelections = ['systematic', 'random', 'manual'] as const;
/** What a failed unit does to the sample: nothing, a higher percentage, or every unit. */
export const onUnitFailActions = ['none', 'raise', 'all'] as const;
/** Why a unit is in the sample. */
export const sampleOrigins = ['plan', 'flag', 'failed_unit', 'inspector'] as const;

export const samplingPaths = {
  removeUnit: '/v1/quality/inspection-units/{inspectionUnitId}/sample-removal',
} as const;

export const samplingMessages = {
  percentage: 'Enter a percentage above 0 and at most 100, as a decimal string.',
  maximumBelowMinimum: 'The maximum is below the minimum.',
  piecesNeedManual: 'A plan on pieces has the selection manual.',
  raiseNeedsPercentage: 'Raising the sample needs the higher percentage.',
  raisedPercentageNeedsRaise: 'A higher percentage goes only with the action raise.',
} as const;

export const sampleErrors = {
  unitHasResult: {
    code: 'unit_has_result',
    message: 'This unit has results, so it stays in the sample.',
  },
  unitJoinedByRule: {
    code: 'unit_joined_by_rule',
    message: 'This unit joined by a flag or after a failed unit, so it stays in the sample.',
  },
  unitNotInSample: { code: 'unit_not_in_sample', message: 'This unit is not in the sample.' },
  unitRemovedFromSample: {
    code: 'unit_removed_from_sample',
    message: 'This unit was taken out of the sample.',
  },
  removalReasonUnknown: {
    code: 'removal_reason_unknown',
    message: 'No such reason for taking a unit out.',
  },
  sampleNotFinished: {
    code: 'sample_not_finished',
    message: 'Finish every unit of the sample before finishing the lot.',
  },
  piecesCheckedRequired: {
    code: 'pieces_checked_required',
    message: 'State how many pieces of this unit were checked.',
  },
  piecesCheckedNotAllowed: {
    code: 'pieces_checked_not_allowed',
    message: 'This inspection counts units, not pieces.',
  },
  piecesCheckedTooMany: {
    code: 'pieces_checked_too_many',
    message: 'More pieces were checked than the unit holds.',
  },
  samplePiecesShort: {
    code: 'sample_pieces_short',
    message: 'Fewer pieces were checked than the sample needs.',
  },
  samplingTableHasNoBand: {
    code: 'sampling_table_has_no_band',
    message: 'The sampling table has no row for this lot size.',
  },
  piecesBasisNeedsCountUnit: {
    code: 'pieces_basis_needs_count_unit',
    message: 'A plan on pieces needs a lot counted in whole pieces.',
  },
} as const;

const count = z.number().int().min(0);
const countFromOne = z.number().int().min(1);

/** Above 0 and at most 100. The text is matched, so no decimal becomes a JavaScript number. */
export const samplingPercentageSchema = quantitySchema.shape.value.regex(
  /^(?!0(\.0+)?$)(100(\.0+)?|[0-9]{1,2}(\.[0-9]+)?)$/,
  samplingMessages.percentage,
);

const planNumbers = ['percentage', 'minimum', 'maximum', 'fixedCount', 'tableCode'] as const;
type PlanNumber = (typeof planNumbers)[number];

const numbersOfMethod: Record<
  (typeof samplingMethods)[number],
  { needed: readonly PlanNumber[]; optional: readonly PlanNumber[] }
> = {
  all: { needed: [], optional: [] },
  fixed: { needed: ['fixedCount'], optional: [] },
  percentage: { needed: ['percentage', 'minimum'], optional: ['maximum'] },
  acceptance_table: { needed: ['tableCode'], optional: [] },
};

/** How many units of a lot are inspected and which ones (ADR-0026, amendment of 25 Dec 2026, S1). */
export const samplingPlanSchema = z
  .object({
    method: z.enum(samplingMethods),
    basis: z.enum(samplingBases),
    selection: z.enum(samplingSelections),
    percentage: samplingPercentageSchema.optional(),
    minimum: countFromOne.optional(),
    maximum: countFromOne.optional(),
    fixedCount: countFromOne.optional(),
    tableCode: code.optional(),
    /** Units that receiving flagged join the sample, on top of the plan's count. */
    flaggedUnitsJoin: z.boolean(),
    onUnitFail: z.object({
      action: z.enum(onUnitFailActions),
      raisedPercentage: samplingPercentageSchema.optional(),
    }),
  })
  .superRefine((plan, context) => {
    const refuse = (path: string[], message: string) =>
      context.addIssue({ code: 'custom', path, message });
    const { needed, optional } = numbersOfMethod[plan.method];
    for (const field of planNumbers) {
      const isGiven = plan[field] !== undefined;
      if (needed.includes(field) && !isGiven) {
        refuse([field], `A plan with the method ${plan.method} needs ${field}.`);
      }
      if (isGiven && !needed.includes(field) && !optional.includes(field)) {
        refuse([field], `A plan with the method ${plan.method} has no ${field}.`);
      }
    }
    if (plan.minimum !== undefined && plan.maximum !== undefined && plan.maximum < plan.minimum) {
      refuse(['maximum'], samplingMessages.maximumBelowMinimum);
    }
    if (plan.basis === 'pieces' && plan.selection !== 'manual') {
      refuse(['selection'], samplingMessages.piecesNeedManual);
    }
    const raises = plan.onUnitFail.action === 'raise';
    const hasRaisedPercentage = plan.onUnitFail.raisedPercentage !== undefined;
    if (raises !== hasRaisedPercentage) {
      refuse(
        ['onUnitFail', 'raisedPercentage'],
        raises
          ? samplingMessages.raiseNeedsPercentage
          : samplingMessages.raisedPercentageNeedsRaise,
      );
    }
  });

/** An industry's published table, from the pack: the sample size and the two numbers of each class, by lot size. */
export const samplingTableSchema = z.object({
  code,
  label: z.string().min(1),
  classCodes: z.array(code),
  bands: z.array(
    z.object({
      lotSizeFrom: countFromOne,
      /** Null: no upper end. */
      lotSizeTo: countFromOne.nullable(),
      sampleSize: countFromOne,
      /** The most defects of a class the lot may have. */
      accept: z.record(code, count),
      /** The count of defects of a class from which the lot fails. */
      reject: z.record(code, count),
    }),
  ),
});

/** The sample of a run. The sizes count units, or pieces when `basis` is pieces. */
export const inspectionSampleSchema = z
  .object({
    method: z.enum(samplingMethods),
    basis: z.enum(samplingBases),
    selection: z.enum(samplingSelections),
    /** The plan as the inspection keeps it, with the tenant's numbers in place. */
    plan: samplingPlanSchema,
    targetSize: count,
    lotSize: count,
    unitsInSample: count,
    unitsFinished: count,
    piecesChecked: count,
    /** A failed unit made the sample larger. */
    raised: z.boolean(),
    /** The plan was not used, because the request has no handling units. */
    skipped: z.boolean(),
    /** The lot code is null when the units state no lot. */
    lots: z.array(z.object({ lotCode: z.string().nullable(), lotSize: count, targetSize: count })),
  })
  .refine((sample) => sample.skipped || sample.targetSize >= 1, {
    message: 'A sample that is not skipped has at least one unit or piece.',
    path: ['targetSize'],
  });

/** A unit taken out of the sample: the reason in the pack's words, who took it out and when. */
export const sampleRemovalSchema = z.object({
  reasonCode: code,
  reason: z.string(),
  recordedBy: z.string(),
  recordedAt: z.iso.datetime(),
});

/** Takes a unit that cannot be inspected out of the sample. The reason is a code from the pack. */
export const removeSampleUnitSchema = z.object({
  commandId,
  inspectionUnitId: z.uuid(),
  reasonCode: code,
});

export const removeSampleUnitResultSchema = z.object({
  commandId,
  inspectionUnitId: z.uuid(),
  /** The unit that joined in its place; null when the plan picks none or none is left. */
  replacementUnitId: z.uuid().nullable(),
});

export type SamplingPlan = z.infer<typeof samplingPlanSchema>;
export type SamplingTable = z.infer<typeof samplingTableSchema>;
export type InspectionSample = z.infer<typeof inspectionSampleSchema>;
export type SampleOrigin = (typeof sampleOrigins)[number];
export type RemoveSampleUnitInput = z.infer<typeof removeSampleUnitSchema>;
export type RemoveSampleUnitResult = z.infer<typeof removeSampleUnitResultSchema>;
