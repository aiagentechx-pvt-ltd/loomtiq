import { randomUUID } from 'node:crypto';
import { uuidv7 } from '@loomtiq/db';
import { inventoryEventNames, type AdapterCapabilities } from '@loomtiq/contracts';
import { countingDatabase } from '@loomtiq/testing';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import { claimDeliveriesCommand, type ClaimPorts } from '../../application/claim-deliveries';
import { closeRunCommand, openRunCommand, RunTakenError } from '../../application/send-run';
import type { OutboxEvent } from '../../index';
import { eventOf, masters } from '../event-fixture';
import { transferRecord } from '../transfer-record';
import { auditedChanges, switchFlow } from './connection-fixture';
import {
  changeConnection,
  connectedToSend,
  expireRuns,
  queueReversal,
  queueTransfer,
  sentTo,
  storedAttempts,
  storedDeliveries,
  storedRuns,
  worker,
} from './sending-fixture';
import { branchOf, database, home } from './setup-fixture';
import { testAdapter } from './test-adapter';

const longAgo = new Date('2026-12-21T08:00:00Z');
const farAhead = new Date('2126-12-21T08:00:00Z');

const IGNORED = {
  status: 'ignored',
  closedById: uuidv7(),
  closedByName: 'Clerk A',
  closeReason: 'Not needed',
} as const;

interface Scripted {
  readonly capabilities?: Partial<AdapterCapabilities>;
  readonly events?: readonly OutboxEvent[];
  readonly codes?: typeof masters;
}

function portsOf({ capabilities, events = [], codes = masters }: Scripted = {}): ClaimPorts {
  const adapter = testAdapter();
  return {
    adapters: [{ ...adapter, capabilities: { ...adapter.capabilities, ...capabilities } }],
    outboxEventsById: (_tx, ids) =>
      Promise.resolve(events.filter(({ eventId }) => ids.includes(eventId))),
    masters: () => Promise.resolve(codes),
    goodsReceipts: () => Promise.resolve(new Map()),
  };
}

const openRun = async (connectionId: string, counts = { read: 0, notRouted: 0 }) => {
  const body = { commandId: uuidv7(), connectionId, ...counts };
  return (await executeCommand(await worker(), openRunCommand(), body)).data.runId;
};

const closeRun = async (connectionId: string, runId: string) =>
  executeCommand(await worker(), closeRunCommand(), { commandId: uuidv7(), connectionId, runId });

/** One round of a run, as the worker claims it. */
async function claimIn(
  { connectionId, runId }: { connectionId: string; runId: string },
  { caller, ...scripted }: Scripted & { caller?: WriteCaller } = {},
) {
  const command = claimDeliveriesCommand(portsOf(scripted));
  const body = { commandId: uuidv7(), connectionId, runId };
  return (await executeCommand(caller ?? (await worker()), command, body)).data;
}

const claim = async (connectionId: string, scripted: Scripted = {}) =>
  claimIn({ connectionId, runId: await openRun(connectionId) }, scripted);

const claimedIds = ({ claimed }: Awaited<ReturnType<typeof claim>>) =>
  claimed.map(({ deliveryId }) => deliveryId);

const deliveryOf = async (deliveryId: string) =>
  (await storedDeliveries()).find(({ id }) => id === deliveryId);

beforeEach(async () => {
  await database.reset();
});

describe('claiming the deliveries of a round', () => {
  it('#497 TC2 answers the time limit that its leases were set for', async () => {
    const connectionId = await connectedToSend({ adapterTimeoutSeconds: 45 });

    expect(await claim(connectionId)).toEqual({
      claimed: [],
      adapterTimeoutSeconds: 45,
      settled: 0,
    });
  });

  it('#497 TC1 takes the original and leaves its reversal queued', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 5 });
    const { originalId, reversalId } = await queueReversal(connectionId);

    expect(claimedIds(await claim(connectionId))).toEqual([originalId]);
    expect(await deliveryOf(reversalId)).toMatchObject({ status: 'queued' });
  });

  it.each([
    { status: 'error' },
    { status: 'held' },
    { status: 'waiting', nextAttemptAt: farAhead },
    { status: 'sending', leaseUntil: farAhead, sandbox: false, unitMappingsVersion: 1 },
  ] as const)(
    '#497 TC1 holds a reversal back while its original is in status $status',
    async (original) => {
      const connectionId = await connectedToSend();
      await queueReversal(connectionId, { errorClass: 'data', ...original });

      expect(await claim(connectionId)).toMatchObject({ claimed: [], settled: 0 });
    },
  );

  it('#497 TC1 holds a reversal back also when a server with a slow clock stamped it earlier', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 5 });
    const { originalId } = await queueReversal(connectionId, {}, { createdAt: longAgo });

    expect(claimedIds(await claim(connectionId))).toEqual([originalId]);
  });

  it('#497 TC2 takes as many ordering keys as the connection sends in parallel, oldest first', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 2 });
    const second = await queueTransfer(connectionId);
    await queueTransfer(connectionId);
    const first = await queueTransfer(connectionId, { createdAt: longAgo });

    expect(claimedIds(await claim(connectionId))).toEqual([first, second]);
  });

  it('#497 TC2 marks what it takes as being sent, with its target and the end of its lease', async () => {
    const connectionId = await connectedToSend({ adapterTimeoutSeconds: 60 });
    const deliveryId = await queueTransfer(connectionId);

    const { claimed } = await claim(connectionId);

    expect(claimed).toEqual([{ deliveryId, version: 2, action: 'send' }]);
    const stored = await deliveryOf(deliveryId);
    expect(stored).toMatchObject({
      status: 'sending',
      sandbox: false,
      unitMappingsVersion: 1,
      version: 2,
    });
    const leaseMs = (stored?.leaseUntil?.getTime() ?? 0) - (stored?.updatedAt.getTime() ?? 0);
    expect(leaseMs).toBe(150_000);
  });

  it('#497 TC4 leaves a delivery alone until its wait is over', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 2 });
    const waiting = { status: 'waiting', errorClass: 'system_down' } as const;
    const due = await queueTransfer(connectionId, { ...waiting, nextAttemptAt: longAgo });
    await queueTransfer(connectionId, { ...waiting, nextAttemptAt: farAhead });

    expect(claimedIds(await claim(connectionId))).toEqual([due]);
  });

  it.each([IGNORED, { status: 'skipped' } as const])(
    '#497 TC6 skips the reversal of a delivery that is $status',
    async (original) => {
      const connectionId = await connectedToSend();
      const { reversalId } = await queueReversal(connectionId, original);

      expect(await claim(connectionId)).toMatchObject({ claimed: [], settled: 1 });
      expect(await deliveryOf(reversalId)).toMatchObject({ status: 'skipped', attemptCount: 0 });
    },
  );

  it('#497 TC6 skips the reversal of an ignored delivery also when no record could be built', async () => {
    const connectionId = await connectedToSend();
    const { reversalId } = await queueReversal(connectionId, IGNORED, { record: null });

    await claim(connectionId);

    expect(await deliveryOf(reversalId)).toMatchObject({ status: 'skipped' });
  });

  it('#497 TC6 sends a reversal to the sandbox when its original went there', async () => {
    const connectionId = await connectedToSend();
    const { reversalId } = await queueReversal(connectionId, sentTo({ sandbox: true }));

    expect(claimedIds(await claim(connectionId))).toEqual([reversalId]);
    expect(await deliveryOf(reversalId)).toMatchObject({ status: 'sending', sandbox: true });
  });

  it('#497 TC7 stops a quantity with too many decimals, and says where it is', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, { record: transferRecord('1.2355') });

    expect(await claim(connectionId)).toMatchObject({ claimed: [], settled: 1 });

    const errorMessage =
      'TRF-00001, line 1: 1.2355 H87 has more decimals than the 3 the external system takes.';
    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'error',
      errorClass: 'data',
      errorMessage,
      dataTries: 1,
      attemptCount: 1,
    });
    expect(await storedAttempts()).toEqual([
      expect.objectContaining({
        deliveryId,
        outcome: 'failed',
        message: errorMessage,
        payload: null,
      }),
    ]);
  });

  it('#497 TC7 stops a quantity in a unit without a mapping', async () => {
    const connectionId = await connectedToSend({ unitMappingsVersion: 2 });
    const deliveryId = await queueTransfer(connectionId);

    await claim(connectionId);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'error',
      errorMessage:
        'TRF-00001, line 1: 12.500000 H87 cannot be sent, because unit H87 is not mapped.',
    });
  });

  it('#497 TC8 takes nothing while the connection or the flow is paused', async () => {
    const connectionId = await connectedToSend({ state: 'paused' });
    await queueTransfer(connectionId);
    const runId = await openRun(connectionId);
    expect(await claimIn({ connectionId, runId })).toMatchObject({ claimed: [], settled: 0 });

    await changeConnection({ state: 'active' });
    await switchFlow({ connectionId, flowKey: 'transfer', state: 'paused' });

    expect(await claimIn({ connectionId, runId })).toMatchObject({ claimed: [], settled: 0 });
  });

  it('#497 TC9 gives no delivery to two workers that claim at once', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 2 });
    for (let index = 0; index < 4; index += 1) {
      await queueTransfer(connectionId);
    }
    const runId = await openRun(connectionId);

    const rounds = await Promise.all([
      claimIn({ connectionId, runId }),
      claimIn({ connectionId, runId }),
    ]);

    const taken = rounds.flatMap(claimedIds);
    expect(taken).toHaveLength(4);
    expect(new Set(taken).size).toBe(4);
  });

  it('#497 TC10 audits the change of status', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);

    await claim(connectionId);

    expect(await auditedChanges(deliveryId)).toContainEqual({
      field: 'status',
      before: 'queued',
      after: 'sending',
    });
  });

  it('#497 TC2 needs as many statements for 10 deliveries as for 3', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 10 });
    const counting = countingDatabase(database.appUrl, 2);
    const caller = await worker({ db: counting.db });
    const runId = await openRun(connectionId);
    const statementsFor = async (count: number) => {
      for (let index = 0; index < count; index += 1) {
        await queueTransfer(connectionId);
      }
      counting.reset();
      const { claimed } = await claimIn({ connectionId, runId }, { caller });
      expect(claimed).toHaveLength(count);
      return counting.statements();
    };
    try {
      await statementsFor(1);
      expect(await statementsFor(10)).toBe(await statementsFor(3));
    } finally {
      await counting.end();
    }
  });
});

describe('a send that was interrupted', () => {
  const interrupted = {
    status: 'sending',
    leaseUntil: longAgo,
    sandbox: false,
    unitMappingsVersion: 1,
  } as const;

  it('#497 TC5 is recorded as an unknown outcome, and taken again at once', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, interrupted);

    expect((await claim(connectionId)).claimed).toEqual([
      { deliveryId, version: 3, action: 'send' },
    ]);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'sending',
      errorClass: 'unknown_outcome',
      attemptCount: 1,
    });
    expect(await storedAttempts()).toEqual([
      expect.objectContaining({ deliveryId, attemptNumber: 1, outcome: 'unknown_outcome' }),
    ]);
  });

  it('#497 TC5 is held for a person when the adapter cannot look it up', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, interrupted);

    const { claimed } = await claim(connectionId, { capabilities: { lookupByReference: false } });

    expect(claimed).toEqual([]);
    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'held', nextAttemptAt: null });
  });

  it('#497 TC5 is taken over also while the connection is paused', async () => {
    const connectionId = await connectedToSend({ state: 'paused' });
    const deliveryId = await queueTransfer(connectionId, interrupted);

    expect((await claim(connectionId)).claimed).toEqual([]);
    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'waiting',
      errorClass: 'unknown_outcome',
    });
  });

  it('#497 TC5 is only looked up, where it went, when the sandbox switch has moved since', async () => {
    const connectionId = await connectedToSend({ sandbox: true });
    const deliveryId = await queueTransfer(connectionId, interrupted);

    expect((await claim(connectionId)).claimed).toMatchObject([{ deliveryId, action: 'look_up' }]);
    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'sending', sandbox: false });
  });

  it('#497 TC5 is left alone while its lease is running', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, { ...interrupted, leaseUntil: farAhead });

    expect(await claim(connectionId)).toMatchObject({ claimed: [], settled: 0 });
    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'sending', version: 1 });
  });
});

describe('a delivery whose record could not be built', () => {
  const event = {
    eventId: uuidv7(),
    eventName: inventoryEventNames.stockMoved,
    occurredAt: longAgo,
    payload: eventOf('transfer'),
  } as const;
  const withoutRecord = { record: null, sourceEventId: event.eventId };

  it('#497 TC3 is built from its event again, and stored, before it is sent', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, withoutRecord);
    const events = [{ ...event, branchId: branchOf(home()) }];

    expect(claimedIds(await claim(connectionId, { events }))).toEqual([deliveryId]);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'sending',
      record: { kind: 'transfer', movementId: event.payload.movementId },
    });
    expect(await auditedChanges(deliveryId)).toContainEqual({
      field: 'record_hash',
      before: null,
      after: expect.any(String),
    });
  });

  it('#497 TC3 stops again with the reason when a code is still missing', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, withoutRecord);
    const events = [{ ...event, branchId: branchOf(home()) }];

    await claim(connectionId, { events, codes: { ...masters, items: new Map() } });

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'error',
      errorMessage: expect.stringContaining('has no code'),
      record: null,
    });
  });

  it('#497 TC3 stops when its event is no longer there', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId, {
      ...withoutRecord,
      sourceEventId: randomUUID(),
    });

    expect(await claim(connectionId)).toMatchObject({ claimed: [], settled: 1 });
    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'error',
      errorMessage: 'The stock event of this document is no longer there.',
    });
  });
});

describe('the run of a pass', () => {
  it('#497 TC9 is held longer with every claim', async () => {
    const connectionId = await connectedToSend();
    const runId = await openRun(connectionId);
    await expireRuns();

    await claimIn({ connectionId, runId });

    const [run] = await storedRuns();
    expect(run?.leaseUntil?.getTime()).toBeGreaterThan(Date.now());
  });

  it('#497 TC10 counts what its tries came to when it is closed', async () => {
    const connectionId = await connectedToSend({ unitMappingsVersion: 2 });
    await queueTransfer(connectionId);
    const runId = await openRun(connectionId, { read: 4, notRouted: 1 });
    await claimIn({ connectionId, runId });

    await closeRun(connectionId, runId);

    expect(await storedRuns()).toEqual([
      expect.objectContaining({
        kind: 'send',
        read: 4,
        notRouted: 1,
        sent: 0,
        failed: 1,
        leaseUntil: null,
        finishedAt: expect.any(Date),
      }),
    ]);
  });

  it('#497 TC9 is refused while another one is open', async () => {
    const connectionId = await connectedToSend();
    await openRun(connectionId);

    await expect(openRun(connectionId)).rejects.toThrow(RunTakenError);
    expect(await storedRuns()).toHaveLength(1);
  });

  it('#497 TC9 is closed by the next one after its worker stopped, and claims nothing then', async () => {
    const connectionId = await connectedToSend();
    await queueTransfer(connectionId);
    const stoppedRunId = await openRun(connectionId);
    await expireRuns();

    await openRun(connectionId);

    await expect(claimIn({ connectionId, runId: stoppedRunId })).rejects.toThrow(RunTakenError);
    expect((await storedRuns()).map(({ finishedAt }) => finishedAt !== null)).toEqual([
      true,
      false,
    ]);
  });
});
