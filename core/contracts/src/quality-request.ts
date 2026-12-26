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

export const qualityLimits = {
  reasonLength: 200,
  /** Photos on one defect. */
  defectPhotosMax: 5,
} as const;

export const qualityReadPaths = {
  worklist: '/v1/quality/worklist',
  request: '/v1/quality/requests/{requestId}',
  findings: '/v1/quality/requests/{requestId}/findings',
  assignees: '/v1/quality/assignees',
} as const;

export const qualityMessages = {
  reasonRequired: 'Give a reason.',
  reasonTooLong: `A reason is at most ${qualityLimits.reasonLength} characters.`,
  version: 'The version is a whole number from 1.',
  sourceDocumentRequired: 'A request from a goods receipt names its document.',
  productionDocumentRequired: 'A request from production output names its production document.',
  stockKeyAndStockKeys: 'Name one stock key or a list of stock keys, not both.',
  stockKeysRepeat: 'A stock key appears once in a request.',
  stockKeyUnitDiffers: 'A stock key is in the unit of the lot.',
  stockKeyLotMissing: 'State the lot of every stock key, or of none.',
  stockKeysShareAnotherLot: 'All the stock keys are of one lot. Name that lot.',
  stockKeysOfSeveralLots: 'The stock keys are of several lots. Do not name one of them for all.',
  receiptFilterIncomplete: "Give the receipt's module, type and id together.",
} as const;

/** incoming: new material. retest: material inspected again. ad_hoc: someone asked. */
export const inspectionKinds = ['incoming', 'retest', 'ad_hoc'] as const;
/**
 * production_output: what a production order made (ADR-0039 D6). A daily retest-date job would be
 * one more source; it is added when a task needs it.
 */
export const inspectionSources = [
  'goods_receipt',
  'manual',
  'import',
  'production_output',
] as const;
const PRODUCTION_MODULE = 'production';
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

/** The receipt is the request's source without the line: one GRN or ASN, not one line of it. */
export const receiptRefSchema = inspectionSourceDocumentSchema.omit({ lineId: true });

/** The request describes its own lot. */
export const inspectionLotSchema = z.object({
  lotCode: reference,
  quantity: positiveQuantity,
  /** Drums, boxes, bags, pallets: whatever can be sampled. Empty when the plan counts pieces. */
  units: z
    .array(z.object({ label: reference, typeKey: code, quantity: positiveQuantity.nullable() }))
    .max(inventoryCommandLimits.linesMax),
});

/** One stock key of a request made of handling units, with the unit's code and its own quantity. */
export const requestStockKeySchema = z.object({
  stockKeyId: reference,
  handlingUnitCode: reference,
  /** The lot of this unit's stock. Absent when its item is not tracked by lot. */
  lotCode: reference.optional(),
  /** In the lot's unit. The keys add up to the lot quantity; the command checks that with exact decimals. */
  quantity: positiveQuantity,
});

export const qualityStockKeyErrors = {
  doNotAddUp: {
    code: 'stock_keys_do_not_add_up',
    message: 'The stock keys do not add up to the lot quantity.',
  },
  underInspection: {
    code: 'stock_key_under_inspection',
    message: 'This stock is already under inspection by another request.',
  },
} as const;

/**
 * The stock keys state a lot each or none does. When they share one lot, the request names it. When
 * they are of several, the request's own lot code is none of them: a receipt's number and line.
 */
function checkStockKeyLots(
  command: {
    lot: { lotCode: string };
    stockKeys: readonly z.infer<typeof requestStockKeySchema>[];
  },
  context: z.RefinementCtx,
): void {
  const lotCodes = new Set(command.stockKeys.flatMap((key) => key.lotCode ?? []));
  if (lotCodes.size === 0) {
    return;
  }
  command.stockKeys.forEach((key, index) => {
    if (key.lotCode === undefined) {
      context.addIssue({
        code: 'custom',
        message: qualityMessages.stockKeyLotMissing,
        path: ['stockKeys', index, 'lotCode'],
      });
    }
  });
  const isOneLot = lotCodes.size === 1;
  if (lotCodes.has(command.lot.lotCode) !== isOneLot) {
    context.addIssue({
      code: 'custom',
      message: isOneLot
        ? qualityMessages.stockKeysShareAnotherLot
        : qualityMessages.stockKeysOfSeveralLots,
      path: ['lot', 'lotCode'],
    });
  }
}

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
    /** Several stock keys, each with its own quantity. Empty when the request names one key or none. */
    stockKeys: z
      .array(requestStockKeySchema)
      .max(inventoryCommandLimits.linesMax, inventoryCommandMessages.linesTooMany)
      .default([]),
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
  })
  .refine(
    (command) =>
      command.source !== 'production_output' ||
      command.sourceDocument?.module === PRODUCTION_MODULE,
    { message: qualityMessages.productionDocumentRequired, path: ['sourceDocument'] },
  )
  .superRefine((command, context) => {
    if (command.stockKeys.length > 0 && command.stockKeyId !== null) {
      context.addIssue({
        code: 'custom',
        message: qualityMessages.stockKeyAndStockKeys,
        path: ['stockKeys'],
      });
    }
    checkStockKeyLots(command, context);
    const seenKeys = new Set<string>();
    command.stockKeys.forEach((key, index) => {
      if (seenKeys.has(key.stockKeyId)) {
        context.addIssue({
          code: 'custom',
          message: qualityMessages.stockKeysRepeat,
          path: ['stockKeys', index, 'stockKeyId'],
        });
      }
      seenKeys.add(key.stockKeyId);
      if (key.quantity.unit !== command.lot.quantity.unit) {
        context.addIssue({
          code: 'custom',
          message: qualityMessages.stockKeyUnitDiffers,
          path: ['stockKeys', index, 'quantity', 'unit'],
        });
      }
    });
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

/** Gives a request to a person, moves it to someone else, or takes it back when `assigneeId` is null. */
export const assignInspectionRequestSchema = z.object({
  commandId,
  requestId: id,
  expectedVersion: version,
  assigneeId: id.nullable(),
});

export const inspectionAssignmentErrors = {
  requestClosed: {
    code: 'inspection_request_closed',
    message: 'This request is decided or cancelled, so it cannot be given to anyone.',
  },
  notAssignable: {
    code: 'person_not_assignable',
    message: 'This person cannot take an inspection request of this branch.',
  },
} as const;

/** The people a request of the active branch can be given to, by name. */
export const inspectionAssigneesSchema = z.object({ people: z.array(person) });

export const inspectionRequestResultSchema = z.object({
  commandId,
  requestId: id,
  version,
  state: z.enum(inspectionRequestStates),
});

export const worklistQuerySchema = z
  .object({
    state: z.enum(inspectionRequestStates).optional(),
    kind: z.enum(inspectionKinds).optional(),
    search: z.string().optional(),
    dueTo: z.iso.date().optional(),
    /**
     * Only requests whose inspection uses this standard. A request with no inspection yet has no
     * standard, so a filter by one leaves it out.
     */
    standardCode: code.optional(),
    /** The person who started the inspection. */
    inspectorId: id.optional(),
    /** Only requests that the caller has: assigned to them, or with an inspection they started. */
    mine: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .transform((value) => value === true || value === 'true')
      .optional(),
    /** Only requests of one receipt (source module, type and id, without the line): all three or none. */
    receiptModule: receiptRefSchema.shape.module.optional(),
    receiptType: receiptRefSchema.shape.type.optional(),
    receiptId: receiptRefSchema.shape.id.optional(),
    pageSize,
    pageToken: pageToken.optional(),
  })
  .refine(
    (query) => {
      const given = [query.receiptModule, query.receiptType, query.receiptId].filter(
        (part) => part !== undefined,
      );
      return given.length === 0 || given.length === 3;
    },
    { message: qualityMessages.receiptFilterIncomplete, path: ['receiptId'] },
  );

/** A place that holds stock, as quality shows it. */
export const inspectionPlaceSchema = z.object({
  locationId: id,
  code: z.string(),
  name: z.string(),
});

/** A receipt result is pass or fail. A lot result may also be within_tolerance. */
export const receiptResultVerdicts = ['pass', 'fail'] as const;
export const receiptFailVerdict: (typeof receiptResultVerdicts)[number] = 'fail';

export const requestReceiptResultSchema = z.object({
  verdict: z.enum(receiptResultVerdicts),
  reasonCode: code.nullable(),
  recordedAt: z.iso.datetime(),
  recordedBy: z.string(),
});

export type RequestReceiptResult = z.infer<typeof requestReceiptResultSchema>;

/** One lot of a request that covers several, with the handling units that hold it. */
const requestLotSchema = z.object({
  code: z.string(),
  quantity: quantitySchema,
  handlingUnitCodes: z.array(z.string()).min(1),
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
  /**
   * Every lot the request covers, when there are several; `lot.code` is then a reference to the
   * source, not a lot. Absent for one lot, for an item not tracked by lot, and for a request made
   * before lots were stated.
   */
  lots: z.array(requestLotSchema).min(2).optional(),
  dueDate: z.iso.date().nullable(),
  /** Decided by the server from the branch business date. */
  isOverdue: z.boolean(),
  concessionAsked: z.boolean(),
  /**
   * Null while the state is needs_standard, and in Phase 1 always: this is the tenant-standard
   * reference (id, name, version) that ADR-0026 D7 leaves out. A started request's pack standard
   * (code and label) is `inspectionStandard`.
   */
  standard: z.object({ id, name: z.string(), version: z.number().int().min(1) }).nullable(),
  /** The person who started the inspection; null until then. */
  inspector: person.nullable(),
  /** The person the request is given to. Null: nobody. Absent from an older server. */
  assignee: person.nullable().optional(),
  /**
   * Where the lot's stock is now. Null: the request names no stock, or inventory does not know its key.
   * Absent: this host reads no places (inventory is switched off).
   */
  place: inspectionPlaceSchema.nullable().optional(),
  /** The standard the inspection uses, with its label. Absent until an inspection has started. */
  inspectionStandard: z.object({ code, label: z.string().min(1) }).optional(),
  /**
   * The request this one follows, and which round of inspection it is: 2 for the first further
   * inspection. Null and 1 for a request that follows none. Both absent from an older server.
   */
  previousRequestId: id.nullable().optional(),
  round: z.number().int().min(1).optional(),
  /** Handling units the request covers. Absent when the request is not made of units. */
  unitCount: z.number().int().min(1).optional(),
  /** Present once an inspection has started: units finished, and units that can be inspected. */
  inspection: z
    .object({ unitsFinished: z.number().int().min(0), unitsTotal: z.number().int().min(1) })
    .optional(),
  /**
   * The receipt-level result of this request's source, or null when none is recorded.
   * Absent on a worklist row that did not load it. Only a goods receipt request has one.
   */
  receiptResult: requestReceiptResultSchema.nullable().optional(),
  /** The receipt this request belongs to. Absent unless the source is a goods receipt. */
  receipt: receiptRefSchema.optional(),
  /** When the lot result was stored. Null unless the request is awaiting a decision. Absent from an older server. */
  decisionWaitingSince: z.iso.datetime().nullable().optional(),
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
export type AssignInspectionRequestInput = z.infer<typeof assignInspectionRequestSchema>;
export type InspectionAssignees = z.infer<typeof inspectionAssigneesSchema>;
export type InspectionRequestResult = z.infer<typeof inspectionRequestResultSchema>;
export type WorklistQuery = z.infer<typeof worklistQuerySchema>;
export type WorklistRow = z.infer<typeof worklistRowSchema>;
export type InspectionPlace = z.infer<typeof inspectionPlaceSchema>;
export type WorklistPage = z.infer<typeof worklistPageSchema>;
export type ReceiptRef = z.infer<typeof receiptRefSchema>;
