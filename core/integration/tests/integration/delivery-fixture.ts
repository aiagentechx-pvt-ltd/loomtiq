import type { PgInsertValue } from 'drizzle-orm/pg-core';
import { inventoryEventNames, type OutboundRecord } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { SeededTenant } from '@loomtiq/testing';
import { delivery, deliveryAttempt, run } from '../../infra/delivery-schema';
import { rowOf } from './setup-fixture';

export const startedAt = new Date('2026-12-21T10:00:00Z');
export const finishedAt = new Date('2026-12-21T10:00:05Z');
export const leaseUntil = new Date('2026-12-21T10:02:00Z');

export type NewRun = Partial<Omit<PgInsertValue<typeof run>, 'id'>>;
export type NewDelivery = Partial<Omit<PgInsertValue<typeof delivery>, 'id'>>;
export type NewAttempt = Partial<Omit<PgInsertValue<typeof deliveryAttempt>, 'id'>>;

/** The columns of a delivery the external system has taken. */
export const externalReference = {
  externalSystem: 'adapter_a',
  externalDocumentNumber: '5000000001',
  externalYear: '2026',
  externalLines: [{ lineNumber: 1, externalLine: '0001' }],
  sandbox: false,
  unitMappingsVersion: 1,
};

/** A transfer of 12.5 H87 on one line, unless the test names another quantity. */
export function transferRecord(value = '12.500000'): OutboundRecord {
  const codedRef = (code: string) => ({ id: uuidv7(), code });
  return {
    kind: 'transfer',
    movementId: uuidv7(),
    commandId: uuidv7(),
    branch: codedRef('BR-01'),
    businessDate: '2026-12-21',
    occurredAt: '2026-12-21T09:58:00.000Z',
    reversalOf: null,
    lines: [
      {
        lineNumber: 1,
        item: codedRef('item_a'),
        variant: null,
        quantity: { value, unit: 'H87' },
        baseQuantity: { value, unit: 'H87' },
        lotCode: null,
        owner: { kind: 'own', party: null },
        fromLocation: codedRef('RACK-01'),
        toLocation: codedRef('RACK-02'),
        status: 'available',
      },
    ],
  };
}

/** An open run that sends. */
export async function insertRun(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewRun & { connectionId: string },
): Promise<string> {
  const row = { ...rowOf(tenant), kind: 'send' as const, startedAt, leaseUntil, ...overrides };
  await tx.insert(run).values(row);
  return row.id;
}

/** A queued goods receipt of an event of its own. */
export async function insertDelivery(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewDelivery & { connectionId: string },
): Promise<string> {
  const movementId = uuidv7();
  const row = {
    ...rowOf(tenant),
    flowKey: 'goods_receipt' as const,
    sourceEventId: uuidv7(),
    sourceEventName: inventoryEventNames.stockMoved,
    sourceMovementId: movementId,
    orderingKey: movementId,
    businessDate: '2026-12-21',
    status: 'queued' as const,
    ...overrides,
  };
  await tx.insert(delivery).values(row);
  return row.id;
}

/** The first attempt of a delivery, which the external system took. */
export async function insertAttempt(
  tx: AppDatabase,
  tenant: SeededTenant,
  overrides: NewAttempt & { deliveryId: string; runId: string },
): Promise<string> {
  const row = {
    ...rowOf(tenant),
    attemptNumber: 1,
    trigger: 'first_try' as const,
    startedAt,
    finishedAt,
    outcome: 'delivered' as const,
    sandbox: false,
    payload: transferRecord(),
    ...overrides,
  };
  await tx.insert(deliveryAttempt).values(row);
  return row.id;
}
