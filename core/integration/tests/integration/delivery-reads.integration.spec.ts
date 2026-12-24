import {
  deliveriesSchema,
  deliveryDetailSchema,
  healthSchema,
  integrationOperationErrors,
  integrationOperationLimits,
  runsSchema,
} from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, countingDatabase } from '@loomtiq/testing';
import { readDeliveries, readDelivery } from '../../application/read-deliveries';
import { readHealth } from '../../application/read-health';
import { readRuns } from '../../application/read-runs';
import { administrator, connectBranch, reader, refusalOf } from './connection-fixture';
import {
  finishedAt,
  insertAttempt,
  insertDelivery,
  insertRun,
  startedAt,
  type NewDelivery,
  type NewRun,
} from './delivery-fixture';
import {
  changeConnection,
  connected,
  connectedToSend,
  queueTransfer,
  sentTo,
} from './sending-fixture';
import { branchOf, database, home } from './setup-fixture';

const inError: NewDelivery = { status: 'error', errorClass: 'data', errorMessage: 'No code.' };
const now = new Date('2026-12-22T10:00:00Z');
const minutesBefore = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const store = <T>(write: (tx: AppDatabase) => Promise<T>) =>
  asUser(database, administrator(), write);
const storeRun = (connectionId: string, values: NewRun = {}) =>
  store((tx) => insertRun(tx, home(), { finishedAt, leaseUntil: null, ...values, connectionId }));

/** Another branch with a connection, a delivery in error and a run. */
async function connectSecondBranch() {
  const branchId = branchOf(home(), 1);
  const { connectionId } = await connectBranch({ name: 'Connection B' }, branchId);
  const deliveryId = await store((tx) =>
    insertDelivery(tx, home(), { ...inError, connectionId, branchId, flowKey: 'transfer' }),
  );
  return { connectionId, deliveryId, runId: await storeRun(connectionId, { branchId }) };
}

const list = async (query: Record<string, string> = {}) =>
  deliveriesSchema.parse(await readDeliveries(reader(), query));
const detailOf = async (deliveryId: string) =>
  deliveryDetailSchema.parse(await readDelivery(reader(), deliveryId));
const runs = async (query: Record<string, string>) =>
  runsSchema.parse(await readRuns(reader(), query));
const health = async () => healthSchema.parse(await readHealth(reader(), now));

beforeEach(() => database.reset());

describe('reading the deliveries', () => {
  it('#498 TC4 gives 60 failed deliveries in two pages, oldest first, with no repeats', async () => {
    const connectionId = await connectedToSend();
    const queued: string[] = [];
    // Pairs of one instant: their ids decide.
    for (let index = 0; index < 60; index += 1) {
      const createdAt = new Date(startedAt.getTime() + Math.floor(index / 2));
      queued.push(await queueTransfer(connectionId, { ...inError, createdAt }));
    }

    const first = await list({ pageSize: '50' });
    const second = await list({ pageSize: '50', pageToken: first.nextPageToken ?? '' });

    expect([first.rows.length, second.rows.length]).toEqual([50, 10]);
    expect([...first.rows, ...second.rows].map(({ deliveryId }) => deliveryId)).toEqual(queued);
    expect(second.nextPageToken).toBeNull();
    expect([first.openCount, second.openCount]).toEqual([60, 60]);
  });

  it('#498 TC4 lists the deliveries in error and held, unless another status is asked for', async () => {
    const connectionId = await connectedToSend();
    const failed = await queueTransfer(connectionId, { ...inError, createdAt: minutesBefore(2) });
    const held = await queueTransfer(connectionId, {
      ...inError,
      status: 'held',
      createdAt: minutesBefore(1),
    });
    const sent = await queueTransfer(connectionId, sentTo({ sandbox: false }));

    const queue = await list();
    const delivered = await list({ status: 'delivered' });

    expect(queue.rows.map(({ deliveryId }) => deliveryId)).toEqual([failed, held]);
    expect(delivered.rows.map(({ deliveryId }) => deliveryId)).toEqual([sent]);
    expect(delivered.openCount).toBe(2);
  });

  it('#498 TC4 lists and counts only the connection and the flow that are asked for', async () => {
    const connectionId = await connectedToSend();
    const failed = await queueTransfer(connectionId, inError);
    await queueTransfer(connectionId, { ...inError, flowKey: 'adjustment' });
    await connectSecondBranch();

    const { rows, openCount } = await list({ connectionId, flowKey: 'transfer' });

    expect(rows.map(({ deliveryId }) => deliveryId)).toEqual([failed]);
    expect(openCount).toBe(1);
  });

  it('#498 TC4 shows a row with its connection, its reason and its last attempt', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, { ...inError, attemptCount: 2 });
    const runId = await storeRun(connectionId);
    const lastAttemptAt = minutesBefore(5);
    await store((tx) => insertAttempt(tx, home(), { deliveryId, runId }));
    await store((tx) =>
      insertAttempt(tx, home(), { deliveryId, runId, attemptNumber: 2, finishedAt: lastAttemptAt }),
    );

    expect((await list()).rows).toEqual([
      expect.objectContaining({
        connection: { id: connectionId, name: 'Connection A' },
        documentCode: 'TRF-00001',
        message: 'No code.',
        attemptCount: 2,
        lastAttemptAt: lastAttemptAt.toISOString(),
      }),
    ]);
  });

  it.each([
    ['pageToken', { pageToken: 'next' }],
    ['connectionId', { connectionId: 'a' }],
  ])('#498 TC4 refuses a query whose %s is not valid', async (field, query) => {
    expect(await refusalOf(list(query))).toMatchObject({
      fields: [{ field }],
    });
  });

  it('#498 TC5 shows a delivery with its answer and its attempts, first to last', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, {
      ...sentTo({ sandbox: true }),
      attemptCount: 2,
    });
    const runId = await storeRun(connectionId);
    await store((tx) =>
      insertAttempt(tx, home(), { deliveryId, runId, attemptNumber: 2, trigger: 'retry' }),
    );
    await store((tx) =>
      insertAttempt(tx, home(), {
        deliveryId,
        runId,
        outcome: 'failed',
        errorClass: 'data',
        message: 'No code.',
      }),
    );

    const detail = await detailOf(deliveryId);

    expect(detail).toMatchObject({
      record: { kind: 'transfer' },
      externalReference: {
        system: 'adapter_a',
        documentNumber: '5000000001',
        unitMappingsVersion: 1,
        sandbox: true,
      },
      closedBy: null,
    });
    expect(detail.attempts.map(({ outcome, message }) => [outcome, message])).toEqual([
      ['failed', 'No code.'],
      ['delivered', null],
    ]);
  });

  it('#498 TC5 shows who closed a delivery that never had a record, and why', async () => {
    const closedById = uuidv7();
    const deliveryId = await queueTransfer(await connectedToSend(), {
      status: 'ignored',
      record: null,
      closedById,
      closedByName: 'Clerk A',
      closeReason: 'Entered twice.',
    });

    expect(await detailOf(deliveryId)).toMatchObject({
      record: null,
      externalReference: null,
      closedBy: { id: closedById, name: 'Clerk A' },
      closeReason: 'Entered twice.',
      attempts: [],
    });
  });

  it.each([
    ['of another branch', (ofHome: string) => ofHome],
    ['for an address that is no id', () => 'no-id'],
  ])('#498 TC7 finds no delivery %s', async (_reason, addressOf) => {
    const deliveryId = await queueTransfer(await connectedToSend(), inError);
    const elsewhere = reader(home().users.branch[1]);

    expect(await refusalOf(readDelivery(elsewhere, addressOf(deliveryId)))).toMatchObject({
      code: integrationOperationErrors.deliveryNotFound.code,
    });
  });
});

describe('reading the runs', () => {
  it('#498 TC5 shows a run with its connection, its times and its counts', async () => {
    const connectionId = await connectedToSend();
    const runId = await storeRun(connectionId, { read: 4, sent: 2, failed: 1, notRouted: 1 });

    expect((await runs({ since: startedAt.toISOString() })).rows).toEqual([
      {
        runId,
        connection: { id: connectionId, name: 'Connection A' },
        kind: 'send',
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        read: 4,
        sent: 2,
        failed: 1,
        notRouted: 1,
      },
    ]);
  });

  it('#498 TC5 lists the newest runs since the instant, and no more than the limit', async () => {
    const connectionId = await connectedToSend();
    const startOf = (index: number) => new Date(startedAt.getTime() + index);
    for (let index = 0; index < integrationOperationLimits.runsShownMax + 2; index += 1) {
      await storeRun(connectionId, { startedAt: startOf(index) });
    }

    const all = await runs({ since: startedAt.toISOString() });
    const newest = await runs({
      since: startOf(integrationOperationLimits.runsShownMax).toISOString(),
    });

    expect(all.rows).toHaveLength(integrationOperationLimits.runsShownMax);
    expect(newest.rows.map((row) => row.startedAt)).toEqual([
      startOf(integrationOperationLimits.runsShownMax + 1).toISOString(),
      startOf(integrationOperationLimits.runsShownMax).toISOString(),
    ]);
  });

  it('#498 TC5 lists only the runs of the connection that is asked for', async () => {
    const connectionId = await connectedToSend();
    const runId = await storeRun(connectionId);
    await connectSecondBranch();

    const { rows } = await runs({ since: startedAt.toISOString(), connectionId });

    expect(rows.map((row) => row.runId)).toEqual([runId]);
  });

  it('#498 TC5 refuses an instant that the database does not know', async () => {
    const query = { since: '0000-01-01T00:00:00Z' };

    expect(await refusalOf(runs(query))).toMatchObject({ fields: [{ field: 'since' }] });
  });
});

describe('reading the health', () => {
  it('#498 TC6 is errors for a flow with a failed delivery, and off for a flow that is off', async () => {
    const connectionId = await connected('transfer', 'goods_receipt');
    await queueTransfer(connectionId, inError);

    const { rows } = await health();

    expect(rows).toEqual([
      expect.objectContaining({
        connection: { id: connectionId, name: 'Connection A' },
        adapterKey: 'adapter_a',
        branch: { id: branchOf(home()), code: home().branches[0]?.code },
        paused: false,
        openErrors: 1,
      }),
    ]);
    expect(rows[0]?.flows.map(({ flowKey, health: state }) => [flowKey, state])).toEqual([
      ['goods_receipt', 'healthy'],
      ['transfer', 'errors'],
      ['adjustment', 'off'],
    ]);
  });

  it('#498 TC6 is paused for the flows of a paused connection', async () => {
    await connected('transfer');
    await changeConnection({ state: 'paused' });

    const [row] = (await health()).rows;

    expect(row).toMatchObject({ paused: true, sentLast24h: 0, lastSentAt: null });
    expect(row?.flows.find(({ flowKey }) => flowKey === 'transfer')?.health).toBe('paused');
  });

  it('#498 TC6 counts what each flow sent in the last 24 hours, and when it sent last', async () => {
    const connectionId = await connected('transfer', 'goods_receipt');
    const sentAt = async (flowKey: 'transfer' | 'goods_receipt', minutes: number) =>
      queueTransfer(connectionId, {
        ...sentTo({ sandbox: false }),
        flowKey,
        updatedAt: minutesBefore(minutes),
      });
    await sentAt('transfer', 5);
    await sentAt('transfer', 24 * 60);
    await sentAt('transfer', 24 * 60 + 1);
    await sentAt('goods_receipt', 24 * 60 + 1);

    const [row] = (await health()).rows;

    expect(row).toMatchObject({
      sentLast24h: 2,
      lastSentAt: minutesBefore(5).toISOString(),
      flows: [
        {
          flowKey: 'goods_receipt',
          sentLast24h: 0,
          lastSentAt: minutesBefore(24 * 60 + 1).toISOString(),
        },
        { flowKey: 'transfer', sentLast24h: 2, lastSentAt: minutesBefore(5).toISOString() },
        { flowKey: 'adjustment', sentLast24h: 0, lastSentAt: null },
      ],
    });
  });
});

describe('the branch of the person who reads', () => {
  it('#498 TC7 shows a branch user the deliveries, the runs and the health of their branch only', async () => {
    const connectionId = await connectedToSend();
    await queueTransfer(connectionId, inError);
    await storeRun(connectionId);
    const second = await connectSecondBranch();
    const branchUser = reader(home().users.branch[1]);

    const deliveries = await readDeliveries(branchUser, {});
    const { rows: runRows } = await readRuns(branchUser, { since: startedAt.toISOString() });
    const { rows: healthRows } = await readHealth(branchUser, now);

    expect(deliveries.rows.map(({ deliveryId }) => deliveryId)).toEqual([second.deliveryId]);
    expect(deliveries.openCount).toBe(1);
    expect(runRows.map(({ runId }) => runId)).toEqual([second.runId]);
    expect(healthRows).toEqual([
      expect.objectContaining({
        connection: { id: second.connectionId, name: 'Connection B' },
        openErrors: 1,
      }),
    ]);
  });
});

describe('the statements of the reads', () => {
  it('#498 TC7 are as many for ten deliveries of two connections as for one', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, inError);
    const counting = countingDatabase(database.appUrl, 1);
    const statements = async () => {
      counting.reset();
      const caller = { ...reader(), db: counting.db };
      await readDeliveries(caller, {});
      await readDelivery(caller, deliveryId);
      await readRuns(caller, { since: startedAt.toISOString() });
      await readHealth(caller, now);
      return counting.statements();
    };
    try {
      const forOne = await statements();
      await connectSecondBranch();
      for (let index = 0; index < 8; index += 1) {
        await queueTransfer(connectionId, inError);
        await storeRun(connectionId);
      }

      expect(await statements()).toBe(forOne);
    } finally {
      await counting.end();
    }
  });
});
