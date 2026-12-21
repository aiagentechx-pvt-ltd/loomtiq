import { z } from 'zod';
import { code, commandId, sourceDocumentSchema } from './inventory-commands';
import { quantitySchema, stockStatuses } from './inventory-read';

export const inventoryEventNames = {
  stockMoved: 'inventory.stock_moved.v1',
  statusChanged: 'inventory.status_changed.v1',
} as const;

const id = z.uuid();

/**
 * One end of a movement line: the whole identity of its stock key, so a consumer
 * never needs inventory's stock key table. A dimension the key does not use is null.
 */
const lineEndSchema = z.object({
  stockKeyId: id,
  locationId: id,
  status: z.enum(stockStatuses),
  /** The key's machine token such as `awaiting_qc`, as the inventory commands carry it. */
  statusReason: code.nullable(),
  /** `own`, or the kind of stock held for another party, which `ownerPartyId` then names. */
  ownerKind: code,
  ownerPartyId: id.nullable(),
  segmentId: id.nullable(),
  lotId: id.nullable(),
  serialId: id.nullable(),
  handlingUnitId: id.nullable(),
});

/**
 * The shape of both events. Written in the posting transaction and published from
 * the outbox at least once. Consumers deduplicate on `eventId` and order by
 * `reversalOf ?? movementId` (ADR-0012 §3). No personal data (inventory design §13.1).
 */
const movementEventSchema = z.object({
  eventId: id,
  /** The posted instant, UTC. */
  occurredAt: z.iso.datetime(),
  movementId: id,
  commandId,
  movementType: code,
  branchId: id,
  businessDate: z.iso.date(),
  reversalOf: id.nullable(),
  sourceDocument: sourceDocumentSchema.nullable(),
  reasonCode: code.nullable(),
  dispositionId: id.nullable(),
  lines: z
    .array(
      z.object({
        lineId: id,
        lineNumber: z.number().int().min(1),
        itemId: id,
        variantId: id.nullable(),
        from: lineEndSchema,
        to: lineEndSchema,
        /** As entered. */
        quantity: quantitySchema,
        /** In the item's base unit, as balances hold it. */
        baseQuantity: quantitySchema,
      }),
    )
    .min(1),
});

/** One per movement, with every line. */
export const stockMovedEventSchema = movementEventSchema;

export type StockMovedEvent = z.infer<typeof stockMovedEventSchema>;

/**
 * Written as well when a movement has lines that keep their location and change status
 * (a status change, or the reversal of one). Carries only those lines, under its own `eventId`.
 */
export const statusChangedEventSchema = movementEventSchema;

export type StatusChangedEvent = z.infer<typeof statusChangedEventSchema>;
