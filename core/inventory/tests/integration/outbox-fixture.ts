import {
  inventoryEventNames,
  type StatusChangedEvent,
  type StockMovedEvent,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { stampInsert } from '@loomtiq/write';
import { insertMovement } from '../../infra/ledger-repository';
import { outboxEvent } from '../../infra/outbox-schema';
import { writeStamp } from './stock-seed';

export async function insertSampleMovement(
  tx: AppDatabase,
  user: SeededUser,
  branchId: string,
): Promise<string> {
  const id = uuidv7();
  const stamp = writeStamp(user);
  await insertMovement(tx, stamp, {
    id,
    branchId,
    movementType: 'transfer',
    commandId: uuidv7(),
    businessDate: '2026-12-01',
    postedAt: stamp.at,
    postedByName: 'Sample Clerk',
    sourceDocumentType: null,
    sourceDocumentId: null,
    sourceDocumentCode: null,
    reasonCode: null,
    note: null,
    dispositionId: null,
    reversalOf: null,
  });
  return id;
}

export function samplePayload(input: {
  eventId: string;
  branchId: string;
  movementId: string;
  occurredAt: Date;
}): StockMovedEvent | StatusChangedEvent {
  const key = {
    status: 'available' as const,
    statusReason: null,
    ownerKind: 'own',
    ownerPartyId: null,
    segmentId: null,
    lotId: null,
    serialId: null,
    handlingUnitId: null,
  };
  return {
    eventId: input.eventId,
    occurredAt: input.occurredAt.toISOString(),
    movementId: input.movementId,
    commandId: uuidv7(),
    movementType: 'transfer',
    branchId: input.branchId,
    businessDate: '2026-12-01',
    reversalOf: null,
    sourceDocument: null,
    reasonCode: null,
    dispositionId: null,
    lines: [
      {
        lineId: uuidv7(),
        lineNumber: 1,
        itemId: uuidv7(),
        variantId: null,
        from: { ...key, stockKeyId: uuidv7(), locationId: uuidv7() },
        to: { ...key, stockKeyId: uuidv7(), locationId: uuidv7() },
        quantity: { value: '12.345', unit: 'KGM' },
        baseQuantity: { value: '12.345', unit: 'KGM' },
      },
    ],
  };
}

export interface OutboxEventInput {
  readonly branchId: string;
  readonly movementId: string;
  readonly eventName?: string;
  readonly eventId?: string;
  readonly occurredAt?: Date;
  readonly payload?: unknown;
}

/** Inserts one event row as the given user and returns its id and payload. */
export async function insertOutboxEvent(
  tx: AppDatabase,
  user: SeededUser,
  input: OutboxEventInput,
) {
  const { eventId = uuidv7(), occurredAt = new Date(), branchId, movementId } = input;
  const payload = input.payload ?? samplePayload({ eventId, branchId, movementId, occurredAt });
  await tx.insert(outboxEvent).values({
    id: eventId,
    ...stampInsert({ ...writeStamp(user), at: occurredAt }),
    branchId,
    eventName: input.eventName ?? inventoryEventNames.stockMoved,
    movementId,
    orderingKey: movementId,
    payload,
  });
  return { eventId, payload };
}

/** A movement and its `stock_moved` event, posted at the given instant. */
export async function insertPostedEvent(
  tx: AppDatabase,
  user: SeededUser,
  input: Omit<OutboxEventInput, 'movementId'>,
) {
  const movementId = await insertSampleMovement(tx, user, input.branchId);
  const event = await insertOutboxEvent(tx, user, { ...input, movementId });
  return { ...event, movementId };
}
