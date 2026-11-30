import { z } from 'zod';
import {
  quantitySchema,
  signedQuantitySchema,
  stockAttributeSchema,
  stockStatuses,
} from './inventory-read';

export const inventoryCommandLimits = {
  linesMax: 500,
  noteLength: 500,
  codeLength: 40,
  referenceLength: 100,
} as const;

/** One place for the endpoint paths, so the screens, the floor app and the API cannot drift apart. */
export const inventoryMovementPaths = {
  receipt: '/v1/inventory/movements/receipt',
  putAway: '/v1/inventory/movements/put-away',
  transfer: '/v1/inventory/movements/transfer',
  adjustment: '/v1/inventory/movements/adjustment',
  statusChange: '/v1/inventory/movements/status-change',
} as const;

/** The two codes these commands add to the write envelope (ADR-0008 §3 and §6). */
export const inventoryCommandErrors = {
  idempotencyConflict: {
    code: 'idempotency_conflict',
    message: 'This command id was already used with different content.',
  },
  sequenceGap: {
    code: 'sequence_gap',
    message: 'A command from this device is missing before this one. Resend from the gap.',
  },
} as const;

export const inventoryCommandMessages = {
  commandId: 'The command id must be a UUID version 7.',
  businessDate: 'Enter a date as YYYY-MM-DD.',
  noteTooLong: `A note is at most ${inventoryCommandLimits.noteLength} characters.`,
  linesRequired: 'Add at least one line.',
  linesTooMany: `A command has at most ${inventoryCommandLimits.linesMax} lines.`,
  code: `A code is 1 to ${inventoryCommandLimits.codeLength} lowercase letters, digits or underscores.`,
  quantityPositive: 'The quantity must be more than zero.',
  quantityNotZero: 'The change must not be zero.',
  sequence: 'The sequence is a whole number from 1.',
} as const;

const id = z.uuid();

/** Reason codes, movement sub-types and status reasons come from packs; the contract holds only codes. */
export const code = z
  .string()
  .regex(
    new RegExp(`^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`),
    inventoryCommandMessages.code,
  );

export const reference = z.string().min(1).max(inventoryCommandLimits.referenceLength);

/** A decimal string with no digit from 1 to 9 is zero ("0", "0.0", "-0"). */
const hasNonZeroDigit = (value: string) => /[1-9]/.test(value);

export const positiveQuantity = quantitySchema.refine(
  (quantity) => hasNonZeroDigit(quantity.value),
  {
    message: inventoryCommandMessages.quantityPositive,
    path: ['value'],
  },
);

const nonZeroQuantity = signedQuantitySchema.refine((quantity) => hasNonZeroDigit(quantity.value), {
  message: inventoryCommandMessages.quantityNotZero,
  path: ['value'],
});

/** Rule 11: made once per user intent and reused on every retry (ADR-0008 §1). */
export const commandId = z.uuidv7(inventoryCommandMessages.commandId);

/** The branch comes from the session, never from the body. */
export const commandEnvelope = {
  commandId,
  businessDate: z.iso.date(inventoryCommandMessages.businessDate),
  device: z
    .object({
      deviceId: id,
      sequence: z
        .number()
        .int(inventoryCommandMessages.sequence)
        .min(1, inventoryCommandMessages.sequence),
    })
    .optional(),
  note: z
    .string()
    .max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong)
    .optional(),
};

export const linesOf = <Line extends z.ZodType>(line: Line) =>
  z
    .array(line)
    .min(1, inventoryCommandMessages.linesRequired)
    .max(inventoryCommandLimits.linesMax, inventoryCommandMessages.linesTooMany);

const receiveLineSchema = z.object({
  itemId: id,
  variantId: id.nullable(),
  quantity: positiveQuantity,
  toLocationId: id,
  lot: z.object({ code: reference, attributes: z.array(stockAttributeSchema) }).optional(),
  handlingUnit: z
    .object({
      /** Null: the server numbers it. */
      code: reference.nullable(),
      typeKey: code,
      attributes: z.array(stockAttributeSchema),
    })
    .optional(),
});

const placeStockLineSchema = z.object({
  stockKeyId: id,
  quantity: positiveQuantity,
  toLocationId: id,
});

const adjustLineSchema = z.object({ stockKeyId: id, quantity: nonZeroQuantity });

const changeStatusLineSchema = z.object({
  stockKeyId: id,
  quantity: positiveQuantity,
  toStatus: z.enum(stockStatuses),
  toStatusReason: code.nullable(),
});

export const receiveCommandSchema = z.object({
  ...commandEnvelope,
  /** The purchase order, packing list or ASN the goods come from. */
  lines: linesOf(receiveLineSchema),
});

export const putAwayCommandSchema = z.object({
  ...commandEnvelope,
  lines: linesOf(placeStockLineSchema),
});

/** Within one branch. */
export const transferCommandSchema = z.object({
  ...commandEnvelope,
  lines: linesOf(placeStockLineSchema),
});

export const adjustCommandSchema = z.object({
  ...commandEnvelope,
  reasonCode: code,
  lines: linesOf(adjustLineSchema),
});

/** Whether `toStatus` differs from the stock key's current status needs the database, so the server checks it. */
export const changeStatusCommandSchema = z.object({
  ...commandEnvelope,
  reasonCode: code,
  lines: linesOf(changeStatusLineSchema),
});

/** A replay of the same command returns the same result (ADR-0008 §3). */
export const movementResultSchema = z.object({
  commandId,
  movementId: id,
  lineIds: z.array(id),
});

export type ReceiveCommand = z.infer<typeof receiveCommandSchema>;
export type PutAwayCommand = z.infer<typeof putAwayCommandSchema>;
export type TransferCommand = z.infer<typeof transferCommandSchema>;
export type AdjustCommand = z.infer<typeof adjustCommandSchema>;
export type ChangeStatusCommand = z.infer<typeof changeStatusCommandSchema>;
export type MovementResult = z.infer<typeof movementResultSchema>;
