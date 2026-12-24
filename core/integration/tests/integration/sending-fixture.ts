import { asc, eq } from 'drizzle-orm';
import { permissionKey } from '@loomtiq/auth';
import type { OutboundRecordKind } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import type { WriteCaller } from '@loomtiq/write';
import { deliverySendSave } from '../../domain/permissions';
import { delivery, deliveryAttempt, run } from '../../infra/delivery-schema';
import { connection, flow } from '../../infra/schema';
import { administrator, callerWith, connectBranch, switchFlow } from './connection-fixture';
import { transferRecord } from '../transfer-record';
import { insertDelivery, type NewDelivery } from './delivery-fixture';
import { database, home, insertUnitMapping } from './setup-fixture';
import { testAdapter } from './test-adapter';

export const switchedOnAt = new Date('2026-12-21T08:00:00Z');

/** The worker: a system actor that holds only the internal key. */
export async function worker({
  granted = [permissionKey(deliverySendSave)],
  db = database.app,
} = {}): Promise<WriteCaller> {
  const caller = await callerWith(administrator(), { granted, db });
  return { ...caller, actor: { type: 'system', id: uuidv7(), label: 'system: sending' } };
}

/** A branch with these flows switched on at 08:00. */
export async function connected(...flowKeys: OutboundRecordKind[]): Promise<string> {
  const { connectionId } = await connectBranch();
  const { capabilities } = testAdapter();
  const adapter = testAdapter({ capabilities: { ...capabilities, flows: flowKeys } });
  for (const flowKey of flowKeys) {
    await switchFlow({ connectionId, flowKey, state: 'on' }, adapter);
  }
  await asUser(database, administrator(), (tx) =>
    tx.update(flow).set({ switchedOnAt }).where(eq(flow.state, 'on')),
  );
  return connectionId;
}

/** In the order they are sent. */
export const storedDeliveries = () =>
  asUser(database, administrator(), (tx) =>
    tx.select().from(delivery).orderBy(asc(delivery.createdAt), asc(delivery.id)),
  );

export const deliveryOf = async (deliveryId: string) =>
  (await storedDeliveries()).find(({ id }) => id === deliveryId);

export const storedAttempts = () =>
  asUser(database, administrator(), (tx) =>
    tx.select().from(deliveryAttempt).orderBy(asc(deliveryAttempt.createdAt)),
  );

export const storedRuns = () =>
  asUser(database, administrator(), (tx) => tx.select().from(run).orderBy(asc(run.createdAt)));

export const changeConnection = (values: Partial<typeof connection.$inferInsert>) =>
  asUser(database, administrator(), (tx) => tx.update(connection).set(values));

/** Changes the deliveries that have this id or status. */
export const changeDeliveries = (
  where: { readonly id: string } | { readonly status: NonNullable<NewDelivery['status']> },
  values: Partial<typeof delivery.$inferInsert>,
) =>
  asUser(database, administrator(), (tx) =>
    tx
      .update(delivery)
      .set(values)
      .where('id' in where ? eq(delivery.id, where.id) : eq(delivery.status, where.status)),
  );

/** As when the worker of every open run stopped long ago. */
export const expireRuns = () =>
  asUser(database, administrator(), (tx) => tx.update(run).set({ leaseUntil: switchedOnAt }));

/** A branch that sends transfers to the real system, and may send H87 with three decimals. */
export async function connectedToSend(
  values: Partial<typeof connection.$inferInsert> = {},
): Promise<string> {
  const connectionId = await connected('transfer');
  await asUser(database, administrator(), (tx) =>
    insertUnitMapping(tx, home(), { connectionId, decimals: 3 }),
  );
  await changeConnection({ sandbox: false, unitMappingsVersion: 1, ...values });
  return connectionId;
}

/** A queued transfer of 12.5 H87. */
export const queueTransfer = (connectionId: string, values: NewDelivery = {}): Promise<string> =>
  asUser(database, administrator(), (tx) =>
    insertDelivery(tx, home(), {
      flowKey: 'transfer',
      documentCode: 'TRF-00001',
      record: transferRecord(),
      ...values,
      connectionId,
    }),
  );

const DELIVERED: NewDelivery = {
  status: 'delivered',
  externalSystem: 'adapter_a',
  externalDocumentNumber: '5000000001',
  externalLines: [],
  unitMappingsVersion: 1,
};

/** What a delivery holds after it was sent there. */
export const sentTo = (target: { readonly sandbox: boolean }): NewDelivery => ({
  ...DELIVERED,
  ...target,
});

/** A transfer, queued unless the test says how it ended, and the queued reversal of it. */
export async function queueReversal(
  connectionId: string,
  original: NewDelivery = {},
  reversal: NewDelivery = {},
): Promise<{ originalId: string; reversalId: string }> {
  const movementId = uuidv7();
  const keys = { orderingKey: movementId };
  return {
    originalId: await queueTransfer(connectionId, {
      ...keys,
      sourceMovementId: movementId,
      ...original,
    }),
    reversalId: await queueTransfer(connectionId, { ...keys, ...reversal }),
  };
}
