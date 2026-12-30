import {
  dispositionPostedEventSchema,
  lotResultRecordedEventSchema,
  qualityEventNames,
  type DispositionPostedEvent,
  type LotResultRecordedEvent,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { SeededTenant } from '@loomtiq/testing';
import { insertOutboxEvent } from '../../infra/outbox-repository';
import { insertInspectionRequest } from '../../infra/request-repository';
import { branchOf, stampFor } from './request-fixtures';

/** A request of the tenant's first branch, stored without its command. */
export async function seedRequest(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const id = uuidv7();
  await insertInspectionRequest(tx, stampFor(tenant), {
    id,
    branchId: branchOf(tenant, 0).id,
    number: `INSP-${id}`,
    kind: 'incoming',
    source: 'manual',
    itemId: uuidv7(),
    lotCode: 'LOT-1',
    lotValue: '120.5',
    lotUnit: 'MTR',
    priority: 'normal',
    state: 'awaiting_decision',
  });
  return id;
}

function sampleLot(tenant: SeededTenant, requestId: string) {
  return {
    eventId: uuidv7(),
    occurredAt: new Date().toISOString(),
    branchId: branchOf(tenant, 0).id,
    requestId,
    firstRequestId: requestId,
    isReinspection: false,
    requestKind: 'incoming' as const,
    supplierId: uuidv7(),
    itemId: uuidv7(),
    itemClass: null,
    businessDate: '2026-12-01',
  };
}

async function insertEvent(
  tx: AppDatabase,
  tenant: SeededTenant,
  event: LotResultRecordedEvent | DispositionPostedEvent,
): Promise<void> {
  const eventName =
    'verdict' in event ? qualityEventNames.lotResultRecorded : qualityEventNames.dispositionPosted;
  await insertOutboxEvent(
    tx,
    { ...stampFor(tenant), at: new Date(event.occurredAt) },
    {
      id: event.eventId,
      branchId: event.branchId,
      eventName,
      requestId: event.requestId,
      payload: event,
    },
  );
}

/** Stores the event of a lot result that passed, but for what `change` says. */
export async function insertLotResultEvent(
  tx: AppDatabase,
  tenant: SeededTenant,
  { requestId, ...change }: Partial<LotResultRecordedEvent> & { requestId: string },
): Promise<LotResultRecordedEvent> {
  const event = lotResultRecordedEventSchema.parse({
    ...sampleLot(tenant, requestId),
    verdict: 'pass',
    headline: { code: 'score', value: '12.5' },
    ...change,
  });
  await insertEvent(tx, tenant, event);
  return event;
}

/** Stores the event of a decision that released the lot whole, but for what `change` says. */
export async function insertDecisionEvent(
  tx: AppDatabase,
  tenant: SeededTenant,
  { requestId, ...change }: Partial<DispositionPostedEvent> & { requestId: string },
): Promise<DispositionPostedEvent> {
  const event = dispositionPostedEventSchema.parse({
    ...sampleLot(tenant, requestId),
    dispositionId: uuidv7(),
    hasLotResult: true,
    action: 'release',
    parts: [{ action: 'release', quantity: { value: '120.5', unit: 'MTR' } }],
    ...change,
  });
  await insertEvent(tx, tenant, event);
  return event;
}
