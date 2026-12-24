import { inventoryEventNames } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { takeOutboxEvents } from '../../application/intake';
import type { OutboxEvent } from '../../application/ports';
import { readNeededEventIds } from '../../index';
import { eventOf, masters } from '../event-fixture';
import { administrator, connectBranch, switchFlow } from './connection-fixture';
import type { NewDelivery } from './delivery-fixture';
import {
  changeConnection,
  connected,
  queueTransfer,
  sentTo,
  storedDeliveries,
  switchedOnAt,
  worker,
} from './sending-fixture';
import { branchOf, database, home, insertIntakeCursor } from './setup-fixture';

/** Runs once, after the first of the two reads: how far intake came, and the open deliveries. Both are wrapped, so the test also fails when their order is swapped. */
const between = vi.hoisted(() => ({ reads: () => Promise.resolve() }));

async function runBetweenReads(): Promise<void> {
  const { reads } = between;
  between.reads = () => Promise.resolve();
  await reads();
}

vi.mock('../../infra/intake-cursor-repository', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../infra/intake-cursor-repository')>();
  return {
    ...original,
    findIntakeCursors: async (...asked: Parameters<typeof original.findIntakeCursors>) => {
      const cursors = await original.findIntakeCursors(...asked);
      await runBetweenReads();
      return cursors;
    },
  };
});
vi.mock('../../infra/delivery-queue-queries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../infra/delivery-queue-queries')>();
  return {
    ...original,
    findEventIdsWithOpenDelivery: async (
      ...asked: Parameters<typeof original.findEventIdsWithOpenDelivery>
    ) => {
      const eventIds = await original.findEventIdsWithOpenDelivery(...asked);
      await runBetweenReads();
      return eventIds;
    },
  };
});

const minutesAfterSwitch = (minutes: number) => new Date(switchedOnAt.getTime() + minutes * 60_000);

function postedAt(occurredAt: Date, branchId = branchOf(home())): OutboxEvent {
  return {
    eventId: uuidv7(),
    eventName: inventoryEventNames.stockMoved,
    branchId,
    occurredAt,
    payload: eventOf('transfer'),
  };
}

/** Which of the events are still needed, in the order given. */
async function neededOf(...events: OutboxEvent[]): Promise<OutboxEvent[]> {
  const needed = await asUser(database, administrator(), (tx) => readNeededEventIds(tx, events));
  return events.filter(({ eventId }) => needed.has(eventId));
}

const storeCursor = (connectionId: string, instant: Date) =>
  asUser(database, administrator(), (tx) =>
    insertIntakeCursor(tx, home(), { connectionId, readUpTo: instant }),
  );

beforeEach(() => database.reset());

describe('the outbox events that a connection still needs', () => {
  it('#1337 TC3 are all since the switch-on while intake never ran', async () => {
    await connected('transfer');
    const before = postedAt(minutesAfterSwitch(-1));
    const atSwitchOn = postedAt(switchedOnAt);
    const after = postedAt(minutesAfterSwitch(500));

    expect(await neededOf(before, atSwitchOn, after)).toEqual([atSwitchOn, after]);
  });

  it('#1337 TC3 are those that the next intake pass reads, ten minutes before the last one read', async () => {
    await storeCursor(await connected('transfer'), minutesAfterSwitch(60));
    const read = postedAt(new Date(minutesAfterSwitch(50).getTime() - 1));
    const atStart = postedAt(minutesAfterSwitch(50));
    const unread = postedAt(minutesAfterSwitch(61));

    expect(await neededOf(read, atStart, unread)).toEqual([atStart, unread]);
  });

  it.each(['flow', 'connection'] as const)(
    '#1337 TC3 are kept while the %s is paused',
    async (paused) => {
      const connectionId = await connected('transfer');
      if (paused === 'flow') {
        await switchFlow({ connectionId, flowKey: 'transfer', state: 'paused' });
      } else {
        await changeConnection({ state: 'paused' });
      }
      const event = postedAt(minutesAfterSwitch(1));

      expect(await neededOf(event)).toEqual([event]);
    },
  );

  it('#1337 TC3 start at the first switch-on when a second flow was switched on later', async () => {
    const connectionId = await connected('transfer');
    await switchFlow({ connectionId, flowKey: 'goods_receipt', state: 'on' });
    const event = postedAt(minutesAfterSwitch(1));

    expect(await neededOf(event)).toEqual([event]);
  });

  it('#1337 TC5 are none in a branch without a connection, or while no flow was switched on', async () => {
    await connectBranch();
    const flowsOff = postedAt(minutesAfterSwitch(1));
    const notConnected = postedAt(minutesAfterSwitch(1), branchOf(home(), 1));

    expect(await neededOf(flowsOff, notConnected)).toEqual([]);
  });

  it('#1337 TC4 of one connection do not depend on how far another one has read', async () => {
    await storeCursor(await connected('transfer'), minutesAfterSwitch(60));
    const otherBranch = branchOf(home(), 1);
    const { connectionId } = await connectBranch({ name: 'Connection B' }, otherBranch);
    await switchFlow({ connectionId, flowKey: 'transfer', state: 'on' });
    const read = postedAt(minutesAfterSwitch(1));
    const unread = postedAt(new Date(), otherBranch);

    expect(await neededOf(read, unread)).toEqual([unread]);
  });
});

describe('the outbox events of deliveries', () => {
  const closed = { closedById: uuidv7(), closedByName: 'Clerk A' };
  const twoHoursAfterSwitch = minutesAfterSwitch(120);

  /** A delivery of an event that intake has read long ago. */
  async function eventOfDelivery(values: NewDelivery) {
    const connectionId = await connected('transfer');
    await storeCursor(connectionId, minutesAfterSwitch(60));
    const event = postedAt(minutesAfterSwitch(1));
    await queueTransfer(connectionId, { ...values, sourceEventId: event.eventId });
    return { connectionId, event };
  }

  it.each<NewDelivery>([
    { status: 'queued' },
    { status: 'sending', sandbox: false, unitMappingsVersion: 1, leaseUntil: twoHoursAfterSwitch },
    { status: 'waiting', errorClass: 'system_down', nextAttemptAt: twoHoursAfterSwitch },
    { status: 'held', errorClass: 'unknown_outcome' },
    { status: 'error', errorClass: 'data', record: null },
  ])(
    '#1337 TC2 are needed while the delivery is $status, also when its flow is off',
    async (open) => {
      const { connectionId, event } = await eventOfDelivery(open);
      expect(await neededOf(event)).toEqual([event]);

      await switchFlow({ connectionId, flowKey: 'transfer', state: 'off' });

      expect(await neededOf(event)).toEqual([event]);
    },
  );

  it.each<NewDelivery>([
    sentTo({ sandbox: false }),
    { status: 'ignored', ...closed, closeReason: 'Entered twice.' },
    {
      ...sentTo({ sandbox: false }),
      status: 'marked_posted',
      ...closed,
      unitMappingsVersion: null,
    },
    { status: 'skipped' },
  ])('#1337 TC1 are not needed once the delivery is $status', async (finished) => {
    const { event } = await eventOfDelivery(finished);

    expect(await neededOf(event)).toEqual([]);
  });

  it('#1337 TC2 are needed when intake takes them in while the answer is being read', async () => {
    const connectionId = await connected('transfer');
    const event = postedAt(minutesAfterSwitch(1));
    const muchLater = postedAt(minutesAfterSwitch(60));
    const caller = await worker();
    between.reads = async () => {
      await takeOutboxEvents(
        caller,
        {
          outboxEvents: () => Promise.resolve([event, muchLater]),
          masters: () => Promise.resolve(masters),
          goodsReceipts: () => Promise.resolve(new Map()),
        },
        connectionId,
      );
    };

    expect(await neededOf(event)).toEqual([event]);
    expect(await storedDeliveries()).toHaveLength(2);
  });
});
