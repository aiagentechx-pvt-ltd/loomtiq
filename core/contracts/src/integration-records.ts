import { z } from 'zod';
import { code, commandId, linesOf, reference, sourceDocumentSchema } from './inventory-commands';
import { quantitySchema, stockStatuses } from './inventory-read';

/** The documents loomtiq sends to another system in this phase. Each kind is one flow on a connection. */
export const outboundRecordKinds = [
  'goods_receipt',
  'production_issue',
  'transfer',
  'adjustment',
  'status_change',
] as const;

/** gain: stock came from the adjustment location. loss: stock went to it. */
export const adjustmentDirections = ['gain', 'loss'] as const;

const id = z.uuid();

/** A master named by id and code, so whoever reads the record needs no lookup. */
const codedRef = z.object({ id, code: reference });

/** Every record names the movement it came from. No personal data (inventory design §13.1). */
const header = {
  movementId: id,
  commandId,
  branch: codedRef,
  /** A plain business date at the branch. */
  businessDate: z.iso.date(),
  /** The posted instant, UTC. */
  occurredAt: z.iso.datetime(),
  /** The movement this record undoes. The adapter reverses the document it sent for that one. */
  reversalOf: id.nullable(),
};

const lineBase = {
  lineNumber: z.number().int().min(1),
  item: codedRef,
  variant: codedRef.nullable(),
  /** As entered. */
  quantity: quantitySchema,
  /** In the item's base unit, as balances hold it. */
  baseQuantity: quantitySchema,
  lotCode: reference.nullable(),
  /** Consigned stock stays distinct from own stock: `kind` is `own` or the kind held for another party. */
  owner: z.object({ kind: code, party: codedRef.nullable() }),
};

export const goodsReceiptRecordSchema = z.object({
  kind: z.literal('goods_receipt'),
  ...header,
  /** Null for a receipt posted without a goods receipt. */
  goodsReceipt: z.object({ id, number: reference }).nullable(),
  supplier: codedRef.nullable(),
  lines: linesOf(
    z.object({
      ...lineBase,
      toLocation: codedRef,
      /** The status the stock was received into. */
      status: z.enum(stockStatuses),
      /** The order line this receipt line answers. Null when it answers none. */
      purchaseOrder: z.object({ id, number: reference.nullable(), lineId: id }).nullable(),
    }),
  ),
});

export const productionIssueRecordSchema = z.object({
  kind: z.literal('production_issue'),
  ...header,
  /** The request or order the issue answers, when the movement names one. */
  sourceDocument: sourceDocumentSchema.nullable(),
  lines: linesOf(
    z.object({
      ...lineBase,
      fromLocation: codedRef,
      toLocation: codedRef,
      /** The status the stock was issued from. */
      status: z.enum(stockStatuses),
    }),
  ),
});

export const transferRecordSchema = z.object({
  kind: z.literal('transfer'),
  ...header,
  lines: linesOf(
    z.object({
      ...lineBase,
      fromLocation: codedRef,
      toLocation: codedRef,
      status: z.enum(stockStatuses),
    }),
  ),
});

export const adjustmentRecordSchema = z.object({
  kind: z.literal('adjustment'),
  ...header,
  reasonCode: code.nullable(),
  lines: linesOf(
    z.object({
      ...lineBase,
      location: codedRef,
      status: z.enum(stockStatuses),
      direction: z.enum(adjustmentDirections),
    }),
  ),
});

export const statusChangeRecordSchema = z.object({
  kind: z.literal('status_change'),
  ...header,
  reasonCode: code.nullable(),
  lines: linesOf(
    z.object({
      ...lineBase,
      location: codedRef,
      fromStatus: z.enum(stockStatuses),
      toStatus: z.enum(stockStatuses),
    }),
  ),
});

export const outboundRecordSchema = z.discriminatedUnion('kind', [
  goodsReceiptRecordSchema,
  productionIssueRecordSchema,
  transferRecordSchema,
  adjustmentRecordSchema,
  statusChangeRecordSchema,
]);

export type OutboundRecordKind = (typeof outboundRecordKinds)[number];
export type OutboundRecord = z.infer<typeof outboundRecordSchema>;
