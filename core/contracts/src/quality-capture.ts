import { z } from 'zod';
import { code, commandEnvelope, commandId, reference } from './inventory-commands';
import { quantitySchema, signedQuantitySchema } from './inventory-read';
import { inspectionStates, inspectionVerdicts } from './quality-inspection';
import { inspectionRequestStates, qualityLimits, qualityMessages } from './quality-request';
import { inspectionSampleSchema, sampleOrigins, sampleRemovalSchema } from './quality-sampling';

export const capturePaths = {
  run: '/v1/quality/requests/{requestId}/inspection',
  result: '/v1/quality/inspection-units/{inspectionUnitId}/results',
  defect: '/v1/quality/inspection-units/{inspectionUnitId}/defects',
  defectPhoto: '/v1/quality/inspection-units/{inspectionUnitId}/defects/{lineId}/photos/{fileId}',
  voidLine: '/v1/quality/inspection-units/{inspectionUnitId}/voids',
  finishUnit: '/v1/quality/inspection-units/{inspectionUnitId}/finish',
  finishInspection: '/v1/quality/requests/{requestId}/inspection/finish',
} as const;

export const resultLineKinds = ['characteristic_result', 'defect'] as const;

export const defectPhotoMessages = {
  tooMany: `A defect has at most ${qualityLimits.defectPhotosMax} photos.`,
  repeated: 'Each photo is attached once.',
} as const;

export const captureErrors = {
  unitFinished: {
    code: 'inspection_unit_finished',
    message: 'This unit is finished, so it cannot change.',
  },
  inspectionNotOpen: { code: 'inspection_not_open', message: 'This inspection is finished.' },
  characteristicNotInStandard: {
    code: 'characteristic_not_in_standard',
    message: 'The standard does not measure this.',
  },
  characteristicUnitInvalid: {
    code: 'characteristic_unit_invalid',
    message: 'This unit does not fit what the standard measures.',
  },
  characteristicAlreadyRecorded: {
    code: 'characteristic_already_recorded',
    message: 'This is already recorded. Void it first to record it again.',
  },
  defectNotInCatalogue: {
    code: 'defect_not_in_catalogue',
    message: 'No such defect in the catalogue.',
  },
  severityClassNotAllowed: {
    code: 'severity_class_not_allowed',
    message: 'This defect does not take that severity class.',
  },
  zoneNotInCatalogue: { code: 'zone_not_in_catalogue', message: 'No such zone.' },
  alongUnitInvalid: {
    code: 'along_unit_invalid',
    message: 'A position along the unit is a length.',
  },
  lineAlreadyVoided: { code: 'line_already_voided', message: 'This line is already voided.' },
  measurementsMissing: {
    code: 'unit_measurements_missing',
    message: 'Record what the standard needs before finishing this unit.',
  },
  unitNotFinished: {
    code: 'inspection_unit_not_finished',
    message: 'Finish every unit with results before finishing the lot.',
  },
  tooFewUnits: {
    code: 'too_few_units_inspected',
    message: 'The standard needs more units finished.',
  },
  scoringMethodChanged: {
    code: 'scoring_method_changed',
    message: 'The scoring method changed since this inspection started.',
  },
  unitJudgedEarlier: {
    code: 'unit_judged_in_earlier_round',
    message: 'This unit already has a result from an earlier inspection of the lot.',
  },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const round = z.number().int().min(1);
const decimal = signedQuantitySchema.shape.value;
const reason = z
  .string()
  .trim()
  .min(1, qualityMessages.reasonRequired)
  .max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

export const recordCharacteristicResultSchema = z.object({
  ...commandEnvelope,
  inspectionUnitId: id,
  characteristicCode: code,
  /** Stored as measured, never clamped. The method refuses a value it cannot use. */
  value: signedQuantitySchema,
});

export const recordDefectSchema = z.object({
  ...commandEnvelope,
  inspectionUnitId: id,
  defectCode: code,
  /** Chosen by the inspector on each record, from the classes the defect allows. */
  severityClass: code,
  /** Where along the unit, as a length. */
  along: quantitySchema.nullable(),
  zone: code.nullable(),
  /** Uploaded files that show the defect. No default: it would change the hash of an old retry. */
  photoFileIds: z
    .array(id)
    .max(qualityLimits.defectPhotosMax, defectPhotoMessages.tooMany)
    .refine(
      (fileIds) => new Set(fileIds.map((fileId) => fileId.toLowerCase())).size === fileIds.length,
      defectPhotoMessages.repeated,
    )
    .optional(),
});

export const voidResultLineSchema = z.object({
  ...commandEnvelope,
  inspectionUnitId: id,
  lineKind: z.enum(resultLineKinds),
  lineId: id,
  reason,
});

export const finishUnitSchema = z.object({
  ...commandEnvelope,
  inspectionUnitId: id,
  /** Pieces of the unit that were checked, for a plan on pieces. No default: it would change the hash of an old retry. */
  piecesChecked: z.number().int().min(1).optional(),
});
export const finishInspectionSchema = z.object({
  ...commandEnvelope,
  requestId: id,
  expectedRequestVersion: version,
});

export const captureResultSchema = z.object({ commandId, lineId: id.nullable() });

export const measureSchema = z.object({
  code,
  value: decimal,
  unit: quantitySchema.shape.unit.nullable(),
  decimals: z.number().int().min(0).max(6),
  /** The limit this figure was judged against. */
  limit: decimal.nullable(),
});

export const scoreSchema = z.object({
  verdict: z.enum(inspectionVerdicts),
  grade: z.string().nullable(),
  measures: z.array(measureSchema),
});

const recordedBy = z.object({ recordedBy: z.string(), recordedAt: z.iso.datetime() });

export const measurementLineSchema = z
  .object({ lineId: id, characteristicCode: code, value: signedQuantitySchema })
  .extend(recordedBy.shape);

export const defectLineSchema = z
  .object({
    lineId: id,
    defectCode: code,
    severityClass: code,
    along: quantitySchema.nullable(),
    zone: code.nullable(),
    photoFileIds: z.array(id).default([]),
  })
  .extend(recordedBy.shape);

/** Lines not voided. Stored score once finished; computed from the lines now while open. */
export const inspectionUnitViewSchema = z.object({
  inspectionUnitId: id,
  /** The unit's stock key, which a decision names per unit; null for a request made from a lot. */
  stockKeyId: reference.nullable(),
  label: z.string(),
  quantity: quantitySchema.nullable(),
  state: z.enum(inspectionStates),
  measurements: z.array(measurementLineSchema),
  defects: z.array(defectLineSchema),
  score: scoreSchema.nullable(),
  scoreIsLive: z.boolean(),
  missingCharacteristics: z.array(code),
  /** The lot of the unit's stock; null when the request does not state it. */
  lotCode: z.string().nullable().default(null),
  /** Why the unit is in the sample; null when it is not, or the inspection has no plan. */
  sampleOrigin: z.enum(sampleOrigins).nullable().default(null),
  /** Set once the unit was taken out of the sample. */
  removal: sampleRemovalSchema.nullable().default(null),
  piecesChecked: z.number().int().min(1).nullable().default(null),
  /** The verdict of the unit when an earlier round judged it; it is not inspected again. */
  earlierResult: z
    .object({ round, verdict: z.enum(inspectionVerdicts) })
    .nullable()
    .default(null),
});

export const inspectionRunSchema = z.object({
  inspectionId: id,
  requestId: id,
  requestVersion: version,
  requestState: z.enum(inspectionRequestStates),
  state: z.enum(inspectionStates),
  standard: z.object({
    code,
    version: z.number().int().min(1),
    label: z.string(),
    unitLabel: z.string(),
    minimumUnits: z.number().int().min(1),
    /** How the standard is scored, so a client can choose its capture screen. Absent from an older server. */
    scoringMethodKey: code.optional(),
  }),
  units: z.array(inspectionUnitViewSchema),
  /** Null until the lot is finished. */
  lotResult: scoreSchema
    .extend({
      unitsInspected: z.number().int().min(1),
      /** How many rounds of inspection the result covers. */
      rounds: round.default(1),
    })
    .nullable(),
  /** Null for a standard with no plan. */
  sample: inspectionSampleSchema.nullable().default(null),
  /** 1 for the first inspection of the lot, 2 for the first further one. */
  round: round.default(1),
  /** How many more units this round was asked for; null in the first round. */
  furtherUnits: z.number().int().min(1).nullable().default(null),
});

export type RecordCharacteristicResultInput = z.infer<typeof recordCharacteristicResultSchema>;
export type RecordDefectInput = z.infer<typeof recordDefectSchema>;
export type VoidResultLineInput = z.infer<typeof voidResultLineSchema>;
export type FinishUnitInput = z.infer<typeof finishUnitSchema>;
export type FinishInspectionInput = z.infer<typeof finishInspectionSchema>;
export type InspectionRun = z.infer<typeof inspectionRunSchema>;
export type InspectionUnitView = z.infer<typeof inspectionUnitViewSchema>;
export type Score = z.infer<typeof scoreSchema>;
