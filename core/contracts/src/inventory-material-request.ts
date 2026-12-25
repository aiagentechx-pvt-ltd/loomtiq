import { z } from 'zod';
import {
  code,
  commandEnvelope,
  commandId,
  inventoryCommandMessages,
  linesOf,
  positiveQuantity,
  sourceDocumentSchema,
} from './inventory-commands';
import { pageSize, pageToken, quantitySchema } from './inventory-read';

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const materialRequestPaths = {
  requests: '/v1/inventory/material-requests',
  request: '/v1/inventory/material-requests/{materialRequestId}',
  cancel: '/v1/inventory/material-requests/cancel',
} as const;

/** open: still has open quantity. closed: every line issued, or closed as done after a part issue. cancelled: raised then cancelled. */
export const materialRequestStates = ['open', 'closed', 'cancelled'] as const;

export const materialRequestMessages = {
  neededByBeforeRaised: 'The needed-by date must not be before the business date.',
  duplicateLine: 'An item and variant appear twice.',
  toLocationNotProduction: 'Stock is issued only to a production place.',
  version: 'The version is a whole number from 1.',
} as const;

export const materialRequestErrors = {
  requestNotOpen: {
    code: 'request_not_open',
    message: 'This material request is closed or cancelled.',
  },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, materialRequestMessages.version);
const instant = z.iso.datetime();
const person = z.object({ id, name: z.string() });
const namedRef = z.object({ id, code: z.string(), name: z.string() });
const variantRef = z.object({ id, code: z.string(), label: z.string() });
const locationRef = z.object({ id, code: z.string() });
const forDocumentRef = z.object({ type: z.string(), code: z.string() });

const requestLineInput = z.object({
  itemId: id,
  variantId: id.nullable(),
  quantity: positiveQuantity,
});

const lineKey = (line: { itemId: string; variantId: string | null }) =>
  `${line.itemId}:${line.variantId ?? ''}`;

export const raiseMaterialRequestCommandSchema = z
  .object({
    ...commandEnvelope,
    /** The order, job or plan this request serves. Null when it stands alone. */
    forDocument: sourceDocumentSchema.nullable().default(null),
    neededBy: z.iso.date(inventoryCommandMessages.businessDate),
    /** A production place; the server checks the location type. */
    toLocationId: id,
    lines: linesOf(requestLineInput),
  })
  .refine((command) => command.neededBy >= command.businessDate, {
    message: materialRequestMessages.neededByBeforeRaised,
    path: ['neededBy'],
  })
  .refine((command) => new Set(command.lines.map(lineKey)).size === command.lines.length, {
    message: materialRequestMessages.duplicateLine,
    path: ['lines'],
  });

export const raiseMaterialRequestResultSchema = z.object({
  commandId,
  materialRequestId: id,
  number: z.string(),
  /** One id per command line, in the command's order. */
  lineIds: z.array(id),
});

export const cancelMaterialRequestCommandSchema = z.object({
  commandId,
  materialRequestId: id,
  expectedVersion: version,
  reasonCode: code,
});

export const cancelMaterialRequestResultSchema = z.object({
  commandId,
  materialRequestId: id,
  version,
});

/**
 * Closes a partly issued request as done. Only a nested command sends it; there is no route. Strict,
 * because the reason on the freed holds is always `request_closed` and a caller's own would be lost.
 */
export const closeMaterialRequestCommandSchema = z.strictObject({
  commandId,
  materialRequestId: id,
  /** The version the caller read. */
  version,
});

export const closeMaterialRequestResultSchema = z.object({
  commandId,
  materialRequestId: id,
  state: z.literal('closed'),
  releasedReservationIds: z.array(id),
});

export const materialRequestListQuerySchema = z.object({
  state: z.enum(materialRequestStates).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

const materialRequestRowFields = {
  materialRequestId: id,
  number: z.string(),
  state: z.enum(materialRequestStates),
  forDocument: forDocumentRef.nullable(),
  neededBy: z.iso.date(),
  toLocation: locationRef,
  lineCount: z.number().int().min(0),
  raisedAt: instant,
  raisedBy: person,
};

export const materialRequestRowSchema = z.object(materialRequestRowFields);

export const materialRequestPageSchema = z.object({
  rows: z.array(materialRequestRowSchema),
  nextPageToken: z.string().nullable(),
});

const requestLineSchema = z.object({
  lineId: id,
  lineNo: z.number().int().min(1),
  item: namedRef,
  variant: variantRef.nullable(),
  requested: quantitySchema,
  allocated: quantitySchema,
  issued: quantitySchema,
  /** Remaining to issue; never below zero. */
  open: quantitySchema,
});

export const materialRequestSchema = z.object({
  ...materialRequestRowFields,
  version,
  note: z.string().nullable(),
  lines: z.array(requestLineSchema),
});

export type RaiseMaterialRequestCommand = z.infer<typeof raiseMaterialRequestCommandSchema>;
export type RaiseMaterialRequestResult = z.infer<typeof raiseMaterialRequestResultSchema>;
export type CancelMaterialRequestCommand = z.infer<typeof cancelMaterialRequestCommandSchema>;
export type CancelMaterialRequestResult = z.infer<typeof cancelMaterialRequestResultSchema>;
export type CloseMaterialRequestCommand = z.infer<typeof closeMaterialRequestCommandSchema>;
export type CloseMaterialRequestResult = z.infer<typeof closeMaterialRequestResultSchema>;
export type MaterialRequestListQuery = z.infer<typeof materialRequestListQuerySchema>;
export type MaterialRequestRow = z.infer<typeof materialRequestRowSchema>;
export type MaterialRequestPage = z.infer<typeof materialRequestPageSchema>;
export type MaterialRequest = z.infer<typeof materialRequestSchema>;
