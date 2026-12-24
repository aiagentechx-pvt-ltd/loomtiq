import { integrationBacklogSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase } from '@loomtiq/testing';
import { readBacklog } from '../../application/read-backlog';
import { administrator, connectBranch, reader } from './connection-fixture';
import { insertDelivery, leaseUntil, type NewDelivery } from './delivery-fixture';
import { connectedToSend, queueTransfer, sentTo } from './sending-fixture';
import { branchOf, database, home } from './setup-fixture';

const now = new Date('2026-12-22T10:00:00Z');
const hoursBefore = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

const inError: NewDelivery = { status: 'error', errorClass: 'data' };
const held: NewDelivery = { status: 'held', errorClass: 'period_closed' };
const waiting: NewDelivery = {
  status: 'waiting',
  errorClass: 'system_down',
  nextAttemptAt: now,
};
const sending: NewDelivery = {
  status: 'sending',
  leaseUntil,
  sandbox: false,
  unitMappingsVersion: 1,
};
const closed: NewDelivery = { closedById: uuidv7(), closedByName: 'Clerk A' };

const none = { pending: 0, failed: 0, olderThanOneDay: 0 };

const backlog = async ({ caller = reader(), branchId = branchOf(home()) } = {}) =>
  integrationBacklogSchema.parse(await readBacklog(caller, { branchId, now }));

/** Queued an hour ago, unless the test names another instant. */
async function queueAll(connectionId: string, deliveries: readonly NewDelivery[]) {
  for (const delivery of deliveries) {
    await queueTransfer(connectionId, { createdAt: hoursBefore(1), ...delivery });
  }
}

beforeEach(() => database.reset());

describe('counting the documents that have not reached the external system', () => {
  it('#1279 TC1 counts three on their way, and two in error with one held as failed', async () => {
    await queueAll(await connectedToSend(), [
      {},
      sending,
      waiting,
      inError,
      inError,
      held,
      ...Array.from({ length: 5 }, () => sentTo({ sandbox: false })),
    ]);

    expect(await backlog()).toEqual({ pending: 3, failed: 3, olderThanOneDay: 0 });
  });

  it.each([
    ['pending', {}],
    ['failed', inError],
  ])('#1279 TC2 counts a %s document as old after 24 hours, not before', async (part, delivery) => {
    await queueAll(
      await connectedToSend(),
      [23, 24, 25].map((hours) => ({ ...delivery, createdAt: hoursBefore(hours) })),
    );

    expect(await backlog()).toEqual({ ...none, [part]: 3, olderThanOneDay: 1 });
  });

  it('#1279 TC3 leaves out what was ignored, skipped or marked posted', async () => {
    const old = { createdAt: hoursBefore(25) };
    await queueAll(await connectedToSend(), [
      { ...old, ...closed, status: 'ignored', closeReason: 'Entered twice.' },
      { ...old, status: 'skipped' },
      {
        ...old,
        ...closed,
        ...sentTo({ sandbox: false }),
        status: 'marked_posted',
        unitMappingsVersion: null,
      },
    ]);

    expect(await backlog()).toEqual(none);
  });

  it('#1279 TC4 counts nothing at a branch without a connection', async () => {
    expect(await backlog()).toEqual(none);
  });

  it('#1279 TC1 takes as many statements for six documents as for none', async () => {
    const connectionId = await connectedToSend();
    const counting = countingDatabase(database.appUrl, 1);
    const statements = async () => {
      counting.reset();
      await backlog({ caller: { ...reader(), db: counting.db } });
      return counting.statements();
    };
    try {
      const forNone = await statements();
      await queueAll(connectionId, [{}, sending, waiting, inError, inError, held]);

      expect(await statements()).toBe(forNone);
    } finally {
      await counting.end();
    }
  });

  it('#1279 TC5 counts the active branch only, also for a person who sees every branch', async () => {
    const otherBranchId = branchOf(home(), 1);
    await queueAll(await connectedToSend(), [{}]);
    const { connectionId } = await connectBranch({ name: 'Connection B' }, otherBranchId);
    await asUser(database, administrator(), (tx) =>
      insertDelivery(tx, home(), { ...inError, connectionId, branchId: otherBranchId }),
    );

    expect(await backlog()).toMatchObject({ pending: 1, failed: 0 });
    expect(await backlog({ branchId: otherBranchId })).toMatchObject({ pending: 0, failed: 1 });
  });

  it('#1279 TC5 counts nothing for a person of another branch or another tenant', async () => {
    await queueAll(await connectedToSend(), [{}, inError]);
    const { branch } = home().users;
    const otherTenant = database.fixture.tenants[1];

    expect(await backlog({ caller: reader(branch[1]) })).toEqual(none);
    expect(await backlog({ caller: reader(otherTenant.users.corporate) })).toEqual(none);
  });
});
