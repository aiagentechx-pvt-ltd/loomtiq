import { z } from 'zod';
import { quantitySchema } from './inventory-read';

export const purchasingEventNames = {
  goodsReceiptConfirmed: 'purchasing.goods_receipt_confirmed.v1',
} as const;

const id = z.uuid();

/**
 * Published in the confirm transaction, from the outbox, at least once. Consumers deduplicate on `eventId`.
 * Carries only what purchasing knows: codes, not inventory ids.
 */
export const goodsReceiptConfirmedEventSchema = z.object({
  eventId: id,
  occurredAt: z.iso.datetime(),
  goodsReceiptId: id,
  number: z.string(),
  branchId: id,
  supplierId: id,
  businessDate: z.iso.date(),
  /** The one inventory movement the confirm posted. */
  movementId: id,
  lines: z.array(
    z.object({
      lineId: id,
      /** Each line names its own purchase order line: one receipt may span several orders. */
      purchaseOrderLineId: id,
      itemId: id,
      variantId: id.nullable(),
      acceptedQuantity: quantitySchema,
      toLocationId: id,
      lot: z.object({ code: z.string() }).nullable(),
      /** The code is null when inventory numbers the unit and does not return the code. */
      handlingUnits: z.array(z.object({ code: z.string().nullable(), typeKey: z.string() })),
      inspectionRequired: z.boolean(),
    }),
  ),
});

export type GoodsReceiptConfirmedEvent = z.infer<typeof goodsReceiptConfirmedEventSchema>;
