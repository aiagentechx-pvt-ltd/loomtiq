import { integrationSetupErrors, inventoryEventNames } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { WriteCaller } from '@loomtiq/write';
import { markPostedManuallyCommand } from '../../application/delivery-actions';
import { runConnection } from '../../index';
import type {
  FindResult,
  IntegrationAdapter,
  OutboundDocument,
  OutboxEvent,
  SendResult,
} from '../../index';
import { eventOf, masters } from '../event-fixture';
import { transferRecord } from '../transfer-record';
import { auditedChanges, refusalOf, run } from './connection-fixture';
import {
  changeConnection,
  changeDeliveries,
  connectedToSend,
  deliveryOf,
  expireRuns,
  queueReversal,
  queueTransfer,
  sentTo,
  storedAttempts,
  storedDeliveries,
  storedRuns,
  switchedOnAt,
  worker,
} from './sending-fixture';
import { branchOf, database, home } from './setup-fixture';
import { testAdapter } from './test-adapter';

const longAgo = new Date('2026-12-21T08:00:00Z');
const numbered = (documentNumber: string) => ({
  system: 'adapter_a',
  documentNumber,
  year: '2026',
  lines: [{ lineNumber: 1, externalLine: '0001' }],
});
const SENT: SendResult = { kind: 'sent', externalReference: numbered('5000000001') };

const failure = (
  errorClass: Extract<SendResult, { kind: 'failed' }>['errorClass'],
  retryAfterSeconds: number | null = null,
): SendResult => ({
  kind: 'failed',
  errorClass,
  message: `It says ${errorClass}.`,
  retryAfterSeconds,
});

/** An external system that answers as told, and remembers what it was asked. */
class ScriptedSystem {
  readonly sent: { readonly document: OutboundDocument; readonly sandbox: boolean }[] = [];
  readonly lookedUp: { readonly reference: string; readonly sandbox: boolean }[] = [];
  readonly folders: (string | undefined)[] = [];
  sendAnswer: () => Promise<SendResult> = () => Promise.resolve(SENT);
  findAnswer: () => Promise<FindResult> = () => Promise.resolve({ kind: 'absent' });

  readonly adapter: IntegrationAdapter = testAdapter({
    send: (target, document) => {
      this.sent.push({ document, sandbox: target.sandbox });
      this.folders.push(target.settings['folder']);
      return this.sendAnswer();
    },
    findByReference: (target, { reference }) => {
      this.lookedUp.push({ reference, sandbox: target.sandbox });
      return this.findAnswer();
    },
  });

  get sentIds(): string[] {
    return this.sent.map(({ document }) => document.reference);
  }
}

describe('one pass for a connection', () => {
  let system: ScriptedSystem;
  let events: OutboxEvent[];
  let outboxEvents: () => Promise<OutboxEvent[]>;
  let outboxEventsById: () => Promise<OutboxEvent[]>;

  const pass = async (
    connectionId: string,
    {
      stop = new AbortController().signal,
      caller,
    }: { stop?: AbortSignal; caller?: WriteCaller } = {},
  ) =>
    runConnection(
      caller ?? (await worker()),
      {
        adapters: [system.adapter],
        outboxEvents: () => outboxEvents(),
        outboxEventsById: () => outboxEventsById(),
        masters: () => Promise.resolve(masters),
        goodsReceipts: () => Promise.resolve(new Map()),
      },
      { connectionId, stop },
    );

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The waits are over: whatever is waiting is due. */
  const letWaitsPass = () => changeDeliveries({ status: 'waiting' }, { nextAttemptAt: longAgo });

  beforeEach(async () => {
    await database.reset();
    system = new ScriptedSystem();
    events = [];
    outboxEvents = () => Promise.resolve(events);
    outboxEventsById = () => Promise.resolve(events);
  });

  it('#497 TC1 takes in an event, sends it and stores the answer', async () => {
    const connectionId = await connectedToSend();
    events = [
      {
        eventId: uuidv7(),
        eventName: inventoryEventNames.stockMoved,
        occurredAt: new Date(switchedOnAt.getTime() + 60_000),
        branchId: branchOf(home()),
        payload: eventOf('transfer'),
      },
    ];

    await pass(connectionId);

    const [stored] = await storedDeliveries();
    expect(stored).toMatchObject({
      status: 'delivered',
      externalSystem: 'adapter_a',
      externalDocumentNumber: '5000000001',
      externalYear: '2026',
      externalLines: [{ lineNumber: 1, externalLine: '0001' }],
      sandbox: false,
      unitMappingsVersion: 1,
      attemptCount: 1,
      leaseUntil: null,
    });
    expect(system.sent[0]?.document).toMatchObject({ reference: stored?.id, original: null });
    expect(await storedRuns()).toEqual([
      expect.objectContaining({ read: 1, sent: 1, failed: 0, finishedAt: expect.any(Date) }),
    ]);
  });

  it('#497 TC1 sends an original and then its reversal, which names the document it undoes', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 5 });
    const { originalId, reversalId } = await queueReversal(connectionId);

    await pass(connectionId);

    expect(system.sentIds).toEqual([originalId, reversalId]);
    expect(system.sent[1]?.document.original).toEqual({
      reference: originalId,
      externalReference: numbered('5000000001'),
    });
  });

  it('#497 TC2 sends no more at once than the connection allows', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 2 });
    for (let index = 0; index < 5; index += 1) {
      await queueTransfer(connectionId);
    }
    let running = 0;
    let most = 0;
    system.sendAnswer = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return SENT;
    };

    await pass(connectionId);

    expect(system.sent).toHaveLength(5);
    expect(most).toBe(2);
  });

  it('#497 TC3 stops a document after three data failures, with three attempts', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    system.sendAnswer = () => Promise.resolve(failure('data'));

    for (let index = 0; index < 4; index += 1) {
      await pass(connectionId);
      await letWaitsPass();
    }

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'error',
      dataTries: 3,
      errorMessage: 'It says data.',
    });
    expect((await storedAttempts()).map(({ trigger, outcome }) => [trigger, outcome])).toEqual([
      ['first_try', 'failed'],
      ['retry', 'failed'],
      ['retry', 'failed'],
    ]);
  });

  it.each([
    { answer: failure('throttled', 120), waitsSeconds: { from: 119, to: 121 } },
    // The first wait of one minute, 20% more or less.
    { answer: failure('system_down'), waitsSeconds: { from: 47, to: 73 } },
  ])('#497 TC4 waits by the retry plan after $answer.errorClass', async (planned) => {
    const connectionId = await connectedToSend({ retryWaitsMinutes: [1, 5] });
    const deliveryId = await queueTransfer(connectionId);
    system.sendAnswer = () => Promise.resolve(planned.answer);

    await pass(connectionId);

    const stored = await deliveryOf(deliveryId);
    expect(stored).toMatchObject({ status: 'waiting', dataTries: 0 });
    const waitMs = (stored?.nextAttemptAt?.getTime() ?? 0) - (stored?.updatedAt.getTime() ?? 0);
    expect(waitMs / 1_000).toBeGreaterThanOrEqual(planned.waitsSeconds.from);
    expect(waitMs / 1_000).toBeLessThanOrEqual(planned.waitsSeconds.to);
  });

  it('#497 TC4 holds a document for a person when the period is closed', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    system.sendAnswer = () => Promise.resolve(failure('period_closed'));

    await pass(connectionId);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'held',
      dataTries: 0,
      nextAttemptAt: null,
    });
  });

  it('#497 TC4 ends the run when the external system is down, and leaves the rest queued', async () => {
    const connectionId = await connectedToSend();
    await queueTransfer(connectionId);
    await queueTransfer(connectionId);
    system.sendAnswer = () => Promise.resolve(failure('system_down'));

    await pass(connectionId);

    expect(system.sent).toHaveLength(1);
    expect(await storedRuns()).toEqual([expect.objectContaining({ sent: 0, failed: 1 })]);
  });

  describe('after the adapter threw while it was sending', () => {
    /** The document may have arrived. Its wait is over. */
    async function unsureDelivery() {
      const connectionId = await connectedToSend();
      const deliveryId = await queueTransfer(connectionId);
      system.sendAnswer = () => Promise.reject(new Error('The line was cut.'));
      await pass(connectionId);
      expect(await deliveryOf(deliveryId)).toMatchObject({
        status: 'waiting',
        errorClass: 'unknown_outcome',
        errorMessage: 'The line was cut.',
      });
      await letWaitsPass();
      system.sendAnswer = () => Promise.resolve(SENT);
      return { connectionId, deliveryId };
    }

    it('#497 TC5 takes the document it finds by its reference, and sends nothing', async () => {
      const { connectionId, deliveryId } = await unsureDelivery();
      system.findAnswer = () =>
        Promise.resolve({ kind: 'found', externalReference: numbered('5000000009') });

      await pass(connectionId);

      expect(system.sent).toHaveLength(1);
      expect(system.lookedUp).toEqual([{ reference: deliveryId, sandbox: false }]);
      expect(await deliveryOf(deliveryId)).toMatchObject({
        status: 'delivered',
        externalDocumentNumber: '5000000009',
        errorClass: null,
      });
      expect((await storedAttempts())[1]).toMatchObject({
        outcome: 'found_by_reference',
        payload: null,
      });
    });

    it('#497 TC5 sends it once more when it is not there', async () => {
      const { connectionId, deliveryId } = await unsureDelivery();

      await pass(connectionId);

      expect(system.sentIds).toEqual([deliveryId, deliveryId]);
      expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'delivered', attemptCount: 2 });
    });

    it('#497 TC5 holds it for a person when nobody can tell', async () => {
      const { connectionId, deliveryId } = await unsureDelivery();
      system.findAnswer = () => Promise.resolve({ kind: 'cannot_tell' });

      await pass(connectionId);

      expect(system.sent).toHaveLength(1);
      expect(await deliveryOf(deliveryId)).toMatchObject({
        status: 'held',
        errorClass: 'unknown_outcome',
      });
    });

    it('#497 TC5 stays unsure, and sends nothing, when the look-up fails too', async () => {
      const { connectionId, deliveryId } = await unsureDelivery();
      system.findAnswer = () => Promise.reject(new Error('Still no line.'));

      await pass(connectionId);

      expect(system.sent).toHaveLength(1);
      expect(await deliveryOf(deliveryId)).toMatchObject({
        status: 'waiting',
        errorClass: 'unknown_outcome',
        errorMessage: 'Still no line.',
      });
    });

    it('#497 TC5 is still only looked up where it went when the sandbox switch moves after a failed look-up', async () => {
      const { connectionId } = await unsureDelivery();
      system.findAnswer = () => Promise.reject(new Error('Still no line.'));
      await pass(connectionId);
      await letWaitsPass();
      await changeConnection({ sandbox: true });

      await pass(connectionId);

      expect(system.lookedUp.map(({ sandbox }) => sandbox)).toEqual([false, false]);
      expect(system.sent).toHaveLength(1);
    });

    it('#497 TC5 looks where it went, and only then sends to the target of today', async () => {
      const { connectionId } = await unsureDelivery();
      await changeConnection({ sandbox: true });

      await pass(connectionId);

      expect(system.lookedUp.map(({ sandbox }) => sandbox)).toEqual([false, true]);
      expect(system.sent.map(({ sandbox }) => sandbox)).toEqual([false, true]);
    });
  });

  it('#497 TC5 gives up on an adapter that does not answer in time', async () => {
    const connectionId = await connectedToSend({ adapterTimeoutSeconds: 5 });
    const deliveryId = await queueTransfer(connectionId);
    const limit = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    system.sendAnswer = () => {
      setTimeout(() => limit.abort(), 0);
      return new Promise(() => undefined);
    };

    await pass(connectionId);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'waiting',
      errorClass: 'unknown_outcome',
      errorMessage: 'No answer within 5 seconds.',
    });
  });

  it('#497 TC5 stores a late answer that the document arrived, after another worker took over', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    system.sendAnswer = async () => {
      await changeDeliveries({ id: deliveryId }, { leaseUntil: longAgo });
      await expireRuns();
      system.sendAnswer = () => Promise.resolve(SENT);
      system.findAnswer = () => Promise.resolve({ kind: 'cannot_tell' });
      await pass(connectionId);
      expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'held' });
      return SENT;
    };

    await pass(connectionId);

    expect(system.sent).toHaveLength(1);
    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'delivered' });
    expect((await storedRuns()).every(({ finishedAt }) => finishedAt !== null)).toBe(true);
  });

  it.each<Parameters<typeof changeDeliveries>[1]>([
    { status: 'ignored', closeReason: 'Not needed.' },
    {
      status: 'marked_posted',
      externalSystem: 'adapter_a',
      externalDocumentNumber: '5000123',
      externalLines: [],
      unitMappingsVersion: null,
    },
  ])(
    '#498 TC2 leaves a delivery $status when its late answer says that it arrived',
    async (settled) => {
      const connectionId = await connectedToSend();
      const deliveryId = await queueTransfer(connectionId);
      system.sendAnswer = async () => {
        const person = { closedById: uuidv7(), closedByName: 'Clerk A' };
        await changeDeliveries({ id: deliveryId }, { ...settled, ...person, leaseUntil: null });
        return SENT;
      };

      await pass(connectionId);

      expect(await deliveryOf(deliveryId)).toMatchObject({ ...settled, attemptCount: 1 });
      expect(await storedAttempts()).toEqual([
        expect.objectContaining({
          outcome: 'delivered',
          message: expect.stringContaining('arrived as 5000000001'),
        }),
      ]);
    },
  );

  it('#498 TC2 sends the reversal of a document marked posted with its number, in the same run as other deliveries', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 2 });
    const { originalId, reversalId } = await queueReversal(connectionId, {
      status: 'error',
      errorClass: 'data',
    });
    const otherId = await queueTransfer(connectionId);
    await run(markPostedManuallyCommand(), {
      commandId: uuidv7(),
      deliveryId: originalId,
      documentNumber: '5000123',
    });

    await pass(connectionId);

    expect(await storedRuns()).toHaveLength(1);
    expect(system.sent.map(({ document }) => document.reference)).toEqual([reversalId, otherId]);
    expect(system.sent[0]?.document.original).toEqual({
      reference: originalId,
      externalReference: expect.objectContaining({ documentNumber: '5000123', lines: [] }),
    });
  });

  it('#497 TC6 sends the reversal of a document that a person marked posted', async () => {
    const connectionId = await connectedToSend();
    const { originalId } = await queueReversal(connectionId, {
      ...sentTo({ sandbox: false }),
      status: 'marked_posted',
      unitMappingsVersion: null,
      closedById: uuidv7(),
      closedByName: 'Clerk A',
    });

    await pass(connectionId);

    expect(system.sent[0]?.document.original).toMatchObject({ reference: originalId });
  });

  it('#497 TC7 never calls the adapter for a quantity with too many decimals', async () => {
    const connectionId = await connectedToSend();
    const record = transferRecord('1.2355');
    const deliveryId = await queueTransfer(connectionId, { record });

    await pass(connectionId);

    expect(system.sent).toEqual([]);
    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'error',
      errorMessage: expect.stringContaining('more decimals'),
    });
    expect(await storedRuns()).toEqual([expect.objectContaining({ sent: 0, failed: 1 })]);
  });

  it('#497 TC8 sends nothing while the connection is paused, and makes no run', async () => {
    const connectionId = await connectedToSend({ state: 'paused' });
    await queueTransfer(connectionId);

    await pass(connectionId);

    expect(system.sent).toEqual([]);
    expect(await storedRuns()).toEqual([]);
  });

  it('#497 TC8 takes no more documents after the server was told to stop', async () => {
    const connectionId = await connectedToSend();
    await queueTransfer(connectionId);
    await queueTransfer(connectionId);
    const server = new AbortController();
    system.sendAnswer = () => {
      server.abort();
      return Promise.resolve(SENT);
    };

    await pass(connectionId, { stop: server.signal });

    expect((await storedDeliveries()).map(({ status }) => status)).toEqual(['delivered', 'queued']);
    expect(await storedRuns()).toEqual([expect.objectContaining({ finishedAt: expect.any(Date) })]);
  });

  it('#497 TC9 sends nothing twice when two workers pass at once', async () => {
    const connectionId = await connectedToSend({ sendsInParallelMax: 2 });
    for (let index = 0; index < 6; index += 1) {
      await queueTransfer(connectionId);
    }

    await Promise.all([pass(connectionId), pass(connectionId)]);

    expect(system.sent).toHaveLength(6);
    expect(new Set(system.sentIds).size).toBe(6);
  });

  it('#497 TC10 audits each change of status, and the hash of what was sent', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);

    await pass(connectionId);

    expect(await auditedChanges(deliveryId)).toContainEqual({
      field: 'status',
      before: 'sending',
      after: 'delivered',
    });
    const [attempt] = await storedAttempts();
    expect(await auditedChanges(attempt?.id ?? '')).toContainEqual({
      field: 'payload_hash',
      before: null,
      after: expect.any(String),
    });
  });

  it('#497 TC1 still sends what is due when intake fails, and says so at the end', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    outboxEvents = () => Promise.reject(new Error('The outbox cannot be read.'));

    await expect(pass(connectionId)).rejects.toThrow('The outbox cannot be read.');

    expect(system.sentIds).toEqual([deliveryId]);
  });

  it('#497 TC5 drops a late answer that the document did not arrive, after another worker took over', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    system.sendAnswer = async () => {
      await changeDeliveries({ id: deliveryId }, { leaseUntil: longAgo });
      await expireRuns();
      system.sendAnswer = () => Promise.resolve(SENT);
      await pass(connectionId);
      return failure('data');
    };

    await pass(connectionId);

    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'delivered', errorClass: null });
  });

  it.each([
    ['a character that is not text', '50\u000000'],
    ['more than it can hold', '5'.repeat(9_000)],
  ])('#497 TC5 is unsure when the document number has %s', async (_fault, documentNumber) => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    system.sendAnswer = () =>
      Promise.resolve({ kind: 'sent', externalReference: numbered(documentNumber) });

    await pass(connectionId);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'waiting',
      errorClass: 'unknown_outcome',
      errorMessage: expect.stringContaining('cannot be stored'),
    });

    await letWaitsPass();
    system.findAnswer = () =>
      Promise.resolve({ kind: 'found', externalReference: numbered(documentNumber) });
    await pass(connectionId);

    expect(await deliveryOf(deliveryId)).toMatchObject({
      status: 'held',
      errorMessage: expect.stringContaining('Mark it posted'),
    });
  });

  it('#497 TC5 keeps where a late document went, when another worker has sent it to the sandbox since', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    system.sendAnswer = async () => {
      await changeDeliveries({ id: deliveryId }, { leaseUntil: longAgo });
      await expireRuns();
      await changeConnection({ sandbox: true });
      system.sendAnswer = () => Promise.resolve(failure('data'));
      await pass(connectionId);
      expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'waiting', sandbox: true });
      return SENT;
    };

    await pass(connectionId);

    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'delivered', sandbox: false });
  });

  it('#497 TC5 stores an answer again when the first try to store it fails', async () => {
    const connectionId = await connectedToSend();
    const deliveryId = await queueTransfer(connectionId);
    const caller = await worker();
    let failsNext = false;
    system.sendAnswer = () => {
      failsNext = true;
      return Promise.resolve(SENT);
    };
    const resolver = {
      resolve: (auth: Parameters<typeof caller.resolver.resolve>[0]) => {
        if (failsNext) {
          failsNext = false;
          return Promise.reject(new Error('The database is busy.'));
        }
        return caller.resolver.resolve(auth);
      },
    };

    await pass(connectionId, { caller: { ...caller, resolver } });

    expect(failsNext).toBe(false);
    expect(system.sent).toHaveLength(1);
    expect(await deliveryOf(deliveryId)).toMatchObject({ status: 'delivered', attemptCount: 1 });
  });

  it.each([uuidv7(), 'no-id'])('#497 TC9 is refused for an unknown connection (%s)', async (id) => {
    expect(await refusalOf(pass(id))).toMatchObject({
      code: integrationSetupErrors.connectionNotFound.code,
    });
  });

  it('#497 TC8 uses the settings a person saved while the run was going on', async () => {
    const connectionId = await connectedToSend();
    await queueTransfer(connectionId);
    await queueTransfer(connectionId);
    system.sendAnswer = async () => {
      await changeConnection({ settings: { folder: 'moved' } });
      return SENT;
    };

    await pass(connectionId);

    expect(system.folders).toEqual(['outbound', 'moved']);
  });

  it('#497 TC9 takes in nothing while another worker has the run', async () => {
    const connectionId = await connectedToSend();
    await queueTransfer(connectionId);
    let reads = 0;
    system.sendAnswer = async () => {
      outboxEvents = () => {
        reads += 1;
        return Promise.resolve([]);
      };
      await pass(connectionId);
      return SENT;
    };

    await pass(connectionId);

    expect(reads).toBe(0);
    expect(await storedRuns()).toHaveLength(1);
  });

  it('#497 TC9 leaves the run open after a fault, and closes it once its lease has ended', async () => {
    const connectionId = await connectedToSend();
    await queueTransfer(connectionId, { record: null });
    outboxEventsById = () => Promise.reject(new Error('The outbox cannot be read.'));
    await expect(pass(connectionId)).rejects.toThrow('The outbox cannot be read.');
    expect(await storedRuns()).toEqual([expect.objectContaining({ finishedAt: null })]);

    outboxEventsById = () => Promise.resolve([]);
    await expireRuns();
    await pass(connectionId);

    expect((await storedRuns()).map(({ finishedAt }) => finishedAt !== null)).toEqual([true, true]);
  });
});
