import { z } from 'zod';
import {
  code,
  commandId,
  inventoryCommandLimits,
  inventoryCommandMessages,
  positiveQuantity,
  reference,
} from './inventory-commands';
import { pageSize, pageToken, quantitySchema } from './inventory-read';

export const qualityLimits = { reasonLength: 200 } as const;

export const qualityReadPaths = {
  worklist: '/v1/quality/worklist',
  request: '/v1/quality/requests/{requestId}',
  findings: '/v1/quality/requests/{requestId}/findings',
} as const;

export const qualityMessages = {
  reasonRequired: 'Give a reason.',
  reasonTooLong: `A reason is at most ${qualityLimits.reasonLength} characters.`,
  version: 'The version is a whole number from 1.',
  sourceDocumentRequired: 'A request from a goods receipt names its document.',
} as const;

/** incoming: new material. retest: material inspected again. ad_hoc: someone asked. */
export const inspectionKinds = ['incoming', 'retest', 'ad_hoc'] as const;
/** A daily retest-date job would be a fourth source; it is added when a task needs it. */
export const inspectionSources = ['goods_receipt', 'manual', 'import'] as const;
export const inspectionRequestStates = [
  'needs_standard',
  'requested',
  'ready',
  'in_progress',
  'awaiting_decision',
  'decided',
  'cancelled',
] as const;
export const inspectionPriorities = ['normal', 'urgent'] as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const person = z.object({ id, name: z.string() });
const namedRef = z.object({ id, code: z.string(), name: z.string() });
const variantRef = z.object({ id, code: z.string(), label: z.string() });

/** All strings: the document may belong to a module this tenant does not run. */
export const inspectionSourceDocumentSchema = z.object({
  module: code,
  type: code,
  id: reference,
  lineId: reference.nullable(),
});

/** The request describes its own lot. */
export const inspectionLotSchema = z.object({
  lotCode: reference,
  quantity: positiveQuantity,
  /** Drums, boxes, bags, pallets: whatever can be sampled. Empty when the plan counts pieces. */
  units: z
    .array(z.object({ label: reference, typeKey: code, quantity: positiveQuantity.nullable() }))
    .max(inventoryCommandLimits.linesMax),
});

export const createInspectionRequestSchema = z
  .object({
    commandId,
    kind: z.enum(inspectionKinds),
    source: z.enum(inspectionSources),
    sourceDocument: inspectionSourceDocumentSchema.nullable(),
    itemId: id,
    variantId: id.nullable(),
    supplierId: id.nullable(),
    /** Inventory's stock key of the lot, as text, so quality works with inventory switched off. Null when there is none. */
    stockKeyId: reference.nullable().default(null),
    lot: inspectionLotSchema,
    /** A business date. Null: the turnaround of the standard decides. */
    dueDate: z.iso.date().nullable(),
    priority: z.enum(inspectionPriorities).default('normal'),
    /** A re-inspection after rework points at the request it follows. */
    previousRequestId: id.nullable(),
    note: z
      .string()
      .max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong)
      .nullable()
      .default(null),
  })
  .refine((command) => command.source !== 'goods_receipt' || command.sourceDocument !== null, {
    message: qualityMessages.sourceDocumentRequired,
    path: ['sourceDocument'],
  });

const reason = z
  .string()
  .trim()
  .min(1, qualityMessages.reasonRequired)
  .max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

export const cancelInspectionRequestSchema = z.object({
  commandId,
  requestId: id,
  expectedVersion: version,
  reason,
});
/** The material is at the inspection place. */
export const markRequestReadySchema = z.object({
  commandId,
  requestId: id,
  expectedVersion: version,
});

export const inspectionRequestResultSchema = z.object({
  commandId,
  requestId: id,
  version,
  state: z.enum(inspectionRequestStates),
});

export const worklistQuerySchema = z.object({
  state: z.enum(inspectionRequestStates).optional(),
  kind: z.enum(inspectionKinds).optional(),
  search: z.string().optional(),
  dueTo: z.iso.date().optional(),
  /** The person who started the inspection. */
  inspectorId: id.optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

/** A place that holds stock, as quality shows it. */
export const inspectionPlaceSchema = z.object({
  locationId: id,
  code: z.string(),
  name: z.string(),
});

export const worklistRowSchema = z.object({
  requestId: id,
  number: z.string(),
  version,
  kind: z.enum(inspectionKinds),
  source: z.enum(inspectionSources),
  state: z.enum(inspectionRequestStates),
  priority: z.enum(inspectionPriorities),
  item: namedRef,
  variant: variantRef.nullable(),
  supplier: namedRef.nullable(),
  lot: z.object({ code: z.string(), quantity: quantitySchema }),
  dueDate: z.iso.date().nullable(),
  /** Decided by the server from the branch business date. */
  isOverdue: z.boolean(),
  concessionAsked: z.boolean(),
  /** Null while the state is needs_standard. */
  standard: z.object({ id, name: z.string(), version: z.number().int().min(1) }).nullable(),
  /** The person who started the inspection; null until then. */
  inspector: person.nullable(),
  /**
   * Where the lot's stock is now. Null: the request names no stock, or inventory does not know its key.
   * Absent: this host reads no places (inventory is switched off).
   */
  place: inspectionPlaceSchema.nullable().optional(),
});

export const worklistPageSchema = z.object({
  rows: z.array(worklistRowSchema),
  nextPageToken: z.string().nullable(),
  /** One entry per state, for the tabs. Counts ignore the `state` filter but follow the other filters. */
  countsByState: z.array(
    z.object({ state: z.enum(inspectionRequestStates), count: z.number().int().min(0) }),
  ),
});

export type CreateInspectionRequestInput = z.infer<typeof createInspectionRequestSchema>;
export type CancelInspectionRequestInput = z.infer<typeof cancelInspectionRequestSchema>;
export type MarkRequestReadyInput = z.infer<typeof markRequestReadySchema>;
export type InspectionRequestResult = z.infer<typeof inspectionRequestResultSchema>;
export type WorklistQuery = z.infer<typeof worklistQuerySchema>;
export type WorklistRow = z.infer<typeof worklistRowSchema>;
export type InspectionPlace = z.infer<typeof inspectionPlaceSchema>;
export type WorklistPage = z.infer<typeof worklistPageSchema>;
