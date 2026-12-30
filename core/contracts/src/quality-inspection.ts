import { z } from 'zod';
import { code, commandEnvelope, commandId } from './inventory-commands';
import { quantitySchema } from './inventory-read';
import { inspectionRequestStates, qualityMessages } from './quality-request';
import { samplingPlanSchema, samplingTableSchema } from './quality-sampling';

export const inspectionPaths = {
  setup: '/v1/quality/inspection-setup',
  start: '/v1/quality/requests/{requestId}/inspection/start',
} as const;

/** pass: within the standard. within_tolerance: inside the last band, flagged. fail: beyond it. */
export const inspectionVerdicts = ['pass', 'within_tolerance', 'fail'] as const;
export const inspectionStates = ['open', 'finished'] as const;

export const inspectionErrors = {
  alreadyStarted: {
    code: 'inspection_already_started',
    message: 'This request already has an inspection.',
  },
  requestNotReady: {
    code: 'inspection_request_not_ready',
    message: 'An inspection starts only when the material is at an inspection place.',
  },
  noUnits: {
    code: 'inspection_request_has_no_units',
    message: 'This request names no stock to inspect.',
  },
  unknownStandard: { code: 'unknown_standard', message: 'No standard has this code.' },
  unknownScoringMethod: {
    code: 'unknown_scoring_method',
    message: 'No scoring method is registered under this key.',
  },
  limitsDoNotFit: {
    code: 'standard_limits_do_not_fit',
    message: 'The limits set for this standard do not fit it. Correct them before starting.',
  },
  standardFixedByRound: {
    code: 'standard_fixed_by_round',
    message: 'A further inspection uses the standard of the one before it.',
  },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const label = z.string().min(1);
const decimals = z.number().int().min(0).max(6);

/** One thing the inspector measures. Phase 1: a decimal quantity. Any unit of the same dimension is accepted. */
export const standardCharacteristicSchema = z.object({
  code,
  label,
  unit: quantitySchema.shape.unit,
  required: z.boolean(),
});

/** A named figure the method returns, with the words and decimals to show it. */
export const standardMeasureSchema = z.object({ code, label, decimals });

/** Served from the pack by the host. Method parameters are not part of the read. */
export const inspectionStandardSchema = z.object({
  code,
  version: z.number().int().min(1),
  packVersion: z.string().min(1),
  label,
  isDefault: z.boolean(),
  /** What one inspected unit is called here, in the pack's words. */
  unitLabel: label,
  /** Units that must be finished before the lot result can be made. */
  minimumUnits: z.number().int().min(1),
  characteristics: z.array(standardCharacteristicSchema).min(1),
  measures: z.array(standardMeasureSchema),
  /** The measure of a lot that suppliers are compared by. Left out when the standard names none. */
  headlineMeasureCode: code.exactOptional(),
  scoringMethodKey: code,
  /** How the sample is picked. Null: the inspector picks at least `minimumUnits`. Null from an older server. */
  sampling: samplingPlanSchema.nullable().default(null),
  /** The table the plan names; null unless its method is acceptance_table. */
  samplingTable: samplingTableSchema.nullable().default(null),
});

export const severityClassSchema = z.object({ code, label, hint: z.string().nullable() });
export const inspectionZoneSchema = z.object({ code, label });
/** `severityClasses` lists the classes the inspector may choose; one entry fixes it. */
export const catalogueDefectSchema = z.object({
  code,
  label,
  severityClasses: z.array(code).min(1),
});

export const inspectionSetupSchema = z.object({
  standards: z.array(inspectionStandardSchema),
  severityClasses: z.array(severityClassSchema),
  zones: z.array(inspectionZoneSchema),
  defects: z.array(catalogueDefectSchema),
  /** Why a unit may be taken out of the sample. Empty: no unit can be, or an older server. */
  unitRemovalReasons: z.array(z.object({ code, label })).default([]),
});

export const startInspectionSchema = z.object({
  ...commandEnvelope,
  requestId: id,
  expectedRequestVersion: version,
  standardCode: code,
});

export const startInspectionResultSchema = z.object({
  commandId,
  requestId: id,
  inspectionId: id,
  version,
  state: z.enum(inspectionRequestStates),
});

export type InspectionStandard = z.infer<typeof inspectionStandardSchema>;
export type InspectionSetup = z.infer<typeof inspectionSetupSchema>;
export type StartInspectionInput = z.infer<typeof startInspectionSchema>;
export type StartInspectionResult = z.infer<typeof startInspectionResultSchema>;
