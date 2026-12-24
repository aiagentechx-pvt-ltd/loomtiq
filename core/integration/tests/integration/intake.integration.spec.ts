import { asc, eq } from 'drizzle-orm';
import { AuthErrorCode, permissionKey } from '@loomtiq/auth';
import {
  integrationSetupErrors,
  inventoryEventNames,
  type OutboundRecordKind,
  type StockMovedEvent,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, countingDatabase } from '@loomtiq/testing';
import type { WriteCaller } from '@loomtiq/write';
import { takeOutboxEvents } from '../../application/intake';
import type { GoodsReceiptOfEvent } from '../../domain/goods-receipt-lines';
import { deliverySendSave } from '../../domain/permissions';
import type { IntegrationPorts, OutboxEvent } from '../../index';
import { delivery } from '../../infra/delivery-schema';
import { flow, intakeCursor } from '../../infra/schema';
import { eventOf, lineOf, masters, receiptLineOf, receiptOf } from '../event-fixture';
import {
  administrator,
  callerWith,
  connectBranch,
  refusalOf,
  switchFlow,
} from './connection-fixture';
import { branchOf, database, home } from './setup-fixture';
import { testAdapter } from './test-adapter';

const { stockMoved, statusChanged } = inventoryEventNames;
const switchedOnAt = new Date('2026-12-21T08:00:00Z');
const minutesAfterSwitch = (minutes: number) => new Date(switchedOnAt.getTime() + minutes * 60_000);

/** The events inventory holds and the goods receipts purchasing holds, as their ports give them. */
class Sources {
  readonly events: OutboxEvent[] = [];
  readonly receipts = new Map<string, GoodsReceiptOfEvent>();

  readonly ports: Pick<IntegrationPorts, 'outboxEvents' | 'masters' | 'goodsReceipts'> = {
    outboxEvents: (_tx, { since, limit }) =>
      Promise.resolve(
        this.events
          .filter(({ occurredAt }) => occurredAt >= since)
          .sort((left, right) => left.occurredAt.getTime() - right.occurredAt.getTime())
          .slice(0, limit),
      ),
    masters: () => Promise.resolve(masters),
    goodsReceipts: () => Promise.resolve(this.receipts),
  };

  post(
    payload: StockMovedEvent,
    {
      eventName = stockMoved,
      occurredAt = minutesAfterSwitch(1),
      branchId = branchOf(home()),
    }: { eventName?: OutboxEvent['eventName']; occurredAt?: Date; branchId?: string } = {},
  ): StockMovedEvent {
    this.events.push({ eventId: uuidv7(), eventName, branchId, occurredAt, payload });
    return payload;
  }
}

/** The worker: a system actor that holds only the internal key. */
async function worker({
  granted = [permissionKey(deliverySendSave)],
  db = database.app,
} = {}): Promise<WriteCaller> {
  const caller = await callerWith(administrator(), { granted, db });
  return { ...caller, actor: { type: 'system', id: uuidv7(), label: 'system: sending' } };
}

const storedDeliveries = () =>
  asUser(database, administrator(), (tx) =>
    tx.select().from(delivery).orderBy(asc(delivery.createdAt), asc(delivery.id)),
  );

const storedCursor = () =>
  asUser(database, administrator(), async (tx) => (await tx.select().from(intakeCursor))[0]);

const auditCount = () => asUser(database, administrator(), (tx) => tx.$count(auditEntryProbe));

/** A branch with these flows switched on at 08:00. */
async function connected(...flowKeys: OutboundRecordKind[]) {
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

describe('one pass of intake', () => {
  let sources: Sources;
  const pass = async (connectionId: string, caller?: WriteCaller) =>
    takeOutboxEvents(caller ?? (await worker()), sources.ports, connectionId);

  beforeEach(async () => {
    await database.reset();
    sources = new Sources();
  });

  it('#496 TC1 queues a goods receipt with its order link, and audits the new delivery', async () => {
    const connectionId = await connected('goods_receipt');
    const goodsReceiptId = uuidv7();
    const receipt = sources.post(
      eventOf('receipt', [lineOf()], {
        sourceDocument: { type: 'goods_receipt', id: goodsReceiptId, code: 'GRN-00001' },
      }),
    );
    const line = receiptLineOf();
    sources.receipts.set(goodsReceiptId, receiptOf(receipt, [line]));

    expect(await pass(connectionId)).toEqual({ read: 1, notRouted: 0, deliveriesMade: 1 });

    const [queued] = await storedDeliveries();
    expect(queued).toMatchObject({
      status: 'queued',
      flowKey: 'goods_receipt',
      documentCode: 'GRN-00001',
      sourceMovementId: receipt.movementId,
      orderingKey: receipt.movementId,
      record: {
        kind: 'goods_receipt',
        lines: [{ purchaseOrder: { ...line.purchaseOrder, lineId: line.purchaseOrderLineId } }],
      },
    });
    const audited = await asUser(database, administrator(), (tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(eq(auditEntryProbe.entityId, queued?.id ?? '')),
    );
    expect(audited).toContainEqual(
      expect.objectContaining({ entity: 'delivery', fieldName: 'status', afterValue: 'queued' }),
    );
  });

  it('#496 TC2 makes no second delivery, and writes nothing, when it reads the same events again', async () => {
    const connectionId = await connected('transfer');
    sources.post(eventOf('transfer'));
    await pass(connectionId);
    const audited = await auditCount();

    expect(await pass(connectionId)).toEqual({ read: 0, notRouted: 0, deliveriesMade: 0 });

    expect(await storedDeliveries()).toHaveLength(1);
    expect(await auditCount()).toBe(audited);
  });

  it('#496 TC3 takes nothing from before the switch-on instant, of a flow that is off, or of another branch', async () => {
    const connectionId = await connected('transfer');
    sources.post(eventOf('transfer'), { occurredAt: minutesAfterSwitch(-1) });
    sources.post(eventOf('adjustment'));
    sources.post(eventOf('transfer'), { branchId: branchOf(home(), 1) });

    await pass(connectionId);

    expect(await storedDeliveries()).toEqual([]);
  });

  it('#496 TC3 reads nothing while every flow is off', async () => {
    const connectionId = await connected();
    sources.post(eventOf('transfer'));

    expect(await pass(connectionId)).toEqual({ read: 0, notRouted: 0, deliveriesMade: 0 });
    expect(await storedCursor()).toBeUndefined();
  });

  it('#496 TC4 queues a status change once, from its status event', async () => {
    const connectionId = await connected('status_change');
    const change = eventOf('status_change', undefined, { reasonCode: 'inspection' });
    sources.post(change);
    sources.post(change, { eventName: statusChanged });

    expect(await pass(connectionId)).toMatchObject({ deliveriesMade: 1 });

    expect(await storedDeliveries()).toEqual([
      expect.objectContaining({ flowKey: 'status_change', sourceEventName: statusChanged }),
    ]);
  });

  it('#496 TC5 queues a reversal under the key of its original, after it', async () => {
    const connectionId = await connected('transfer');
    const original = sources.post(eventOf('transfer'));
    const reversal = sources.post(
      eventOf('reversal', undefined, { reversalOf: original.movementId }),
    );

    await pass(connectionId);

    expect(
      (await storedDeliveries()).map(({ sourceMovementId, orderingKey }) => [
        sourceMovementId,
        orderingKey,
      ]),
    ).toEqual([
      [original.movementId, original.movementId],
      [reversal.movementId, original.movementId],
    ]);
  });

  it('#496 TC6 takes an event that was committed late, five minutes before the cursor', async () => {
    const connectionId = await connected('transfer');
    sources.post(eventOf('transfer'), { occurredAt: minutesAfterSwitch(30) });
    await pass(connectionId);
    const late = sources.post(eventOf('transfer'), { occurredAt: minutesAfterSwitch(25) });

    expect(await pass(connectionId)).toMatchObject({ deliveriesMade: 1 });

    expect((await storedDeliveries()).map(({ sourceMovementId }) => sourceMovementId)).toContain(
      late.movementId,
    );
    expect(await storedCursor()).toMatchObject({ readUpTo: minutesAfterSwitch(30) });
  });

  it('#496 TC7 needs as many statements for 30 events as for 3', async () => {
    const connectionId = await connected('transfer');
    const counting = countingDatabase(database.appUrl, 2);
    const caller = await worker({ db: counting.db });
    const statementsFor = async (count: number, minute: number) => {
      Array.from({ length: count }, () =>
        sources.post(eventOf('transfer'), { occurredAt: minutesAfterSwitch(minute) }),
      );
      counting.reset();
      expect(await pass(connectionId, caller)).toMatchObject({ deliveriesMade: count });
      return counting.statements();
    };
    try {
      await statementsFor(1, 1);
      expect(await statementsFor(30, 40)).toBe(await statementsFor(3, 80));
    } finally {
      await counting.end();
    }
  });

  /** Transfers posted one after another, this many milliseconds apart. */
  const postTransfers = (count: number, apartMs: number) => {
    for (let index = 0; index < count; index += 1) {
      sources.post(eventOf('transfer'), {
        occurredAt: new Date(minutesAfterSwitch(1).getTime() + index * apartMs),
      });
    }
  };

  it('#496 TC7 stops after about 1,000 new events, and the next pass takes the rest', async () => {
    const connectionId = await connected('transfer');
    postTransfers(1_150, 1);

    const first = await pass(connectionId);
    const second = await pass(connectionId);

    expect(first.read).toBeGreaterThanOrEqual(1_000);
    expect(first.read).toBeLessThan(1_100);
    expect(first.read + second.read).toBe(1_150);
    expect(await storedDeliveries()).toHaveLength(1_150);
  });

  it('#496 TC7 reads past an instant that holds more events than a page', async () => {
    const connectionId = await connected('transfer');
    postTransfers(120, 0);
    sources.post(eventOf('transfer'), { occurredAt: minutesAfterSwitch(2) });

    expect(await pass(connectionId)).toEqual({ read: 121, notRouted: 0, deliveriesMade: 121 });
  });

  it('#496 TC7 names the instant that holds more events than it can read', async () => {
    const connectionId = await connected('transfer');
    postTransfers(500, 0);

    await expect(pass(connectionId)).rejects.toThrow(minutesAfterSwitch(1).toISOString());
  });

  it('#496 TC1 queues an event whose record cannot be built as an error, and the others as usual', async () => {
    const connectionId = await connected('goods_receipt', 'transfer');
    sources.post(eventOf('receipt'));
    sources.post(eventOf('transfer'));

    expect(await pass(connectionId)).toMatchObject({ deliveriesMade: 2 });

    expect(await storedDeliveries()).toEqual([
      expect.objectContaining({
        status: 'error',
        errorClass: 'data',
        errorMessage: 'The receipt names no goods receipt.',
        dataTries: 1,
        record: null,
      }),
      expect.objectContaining({ status: 'queued', errorClass: null }),
    ]);
  });

  it('#496 TC3 counts an event of a type nobody knows, once', async () => {
    const connectionId = await connected('transfer');
    sources.post(eventOf('recount'));

    expect(await pass(connectionId)).toEqual({ read: 1, notRouted: 1, deliveriesMade: 0 });
    expect(await pass(connectionId)).toEqual({ read: 0, notRouted: 0, deliveriesMade: 0 });
  });

  it('#496 TC3 stores nothing when a flow is switched off while the page is being read', async () => {
    const connectionId = await connected('transfer');
    sources.post(eventOf('transfer'));
    const { ports } = sources;
    const switchedOffMeanwhile = {
      ...ports,
      masters: async (...wanted: Parameters<typeof ports.masters>) => {
        await switchFlow({ connectionId, flowKey: 'transfer', state: 'off' });
        return ports.masters(...wanted);
      },
    };

    expect(
      await refusalOf(takeOutboxEvents(await worker(), switchedOffMeanwhile, connectionId)),
    ).toMatchObject({ code: integrationSetupErrors.connectionChanged.code });

    expect(await storedDeliveries()).toEqual([]);
    expect(await storedCursor()).toBeUndefined();
  });

  it('#496 TC1 is refused to a caller without the internal key', async () => {
    const connectionId = await connected('transfer');
    sources.post(eventOf('transfer'));

    await expect(pass(connectionId, await worker({ granted: [] }))).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });

    expect(await storedDeliveries()).toEqual([]);
  });
});
