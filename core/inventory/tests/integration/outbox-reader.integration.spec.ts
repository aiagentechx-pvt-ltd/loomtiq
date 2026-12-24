import { inventoryEventNames } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readOutboxEvents } from '../../index';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { insertPostedEvent } from './outbox-fixture';

const database = useTestDatabase();
const home = () => homeTenant(database);
const corporate = () => home().users.corporate;
const branch = (index: 0 | 1) => tenantBranchId(home(), index);

const nineOClock = new Date('2026-12-01T09:00:00.000Z');
const tenOClock = new Date('2026-12-01T10:00:00.000Z');
const elevenOClock = new Date('2026-12-01T11:00:00.000Z');

const postEvent = (input: {
  occurredAt: Date;
  onBranch?: 0 | 1;
  payload?: unknown;
  eventId?: string;
  eventName?: string;
}) =>
  asUser(database, corporate(), (tx) =>
    insertPostedEvent(tx, corporate(), { ...input, branchId: branch(input.onBranch ?? 0) }),
  );

const readAs = (user = corporate(), range = { since: nineOClock, limit: 10 }) =>
  asUser(database, user, (tx) => readOutboxEvents(tx, range));

describe('outbox reader', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#489 INT-T05 TC8 reads the events from an instant on, oldest first, parsed', async () => {
    const latest = await postEvent({ occurredAt: elevenOClock });
    const middle = await postEvent({
      occurredAt: tenOClock,
      eventName: inventoryEventNames.statusChanged,
    });
    await postEvent({ occurredAt: nineOClock });

    const events = await readAs(corporate(), { since: tenOClock, limit: 10 });

    expect(events).toEqual([
      {
        eventId: middle.eventId,
        eventName: inventoryEventNames.statusChanged,
        branchId: branch(0),
        occurredAt: tenOClock,
        payload: middle.payload,
      },
      expect.objectContaining({ eventId: latest.eventId, occurredAt: elevenOClock }),
    ]);
  });

  it('#489 INT-T05 TC8 orders events of one instant by id and stops at the limit', async () => {
    const [first, second, third] = [uuidv7(), uuidv7(), uuidv7()];
    for (const eventId of [third, first, second]) {
      await postEvent({ occurredAt: tenOClock, eventId });
    }

    const events = await readAs(corporate(), { since: nineOClock, limit: 2 });

    expect(events.map((event) => event.eventId)).toEqual([first, second]);
  });

  it.each([0, 501])('#489 INT-T05 TC8 refuses a limit of %i', async (limit) => {
    await expect(readAs(corporate(), { since: nineOClock, limit })).rejects.toThrow(
      `readOutboxEvents limit must be 1 to 500, received ${limit}.`,
    );
  });

  it('#489 INT-T05 TC8 names an event whose payload does not fit its schema', async () => {
    const { eventId } = await postEvent({ occurredAt: tenOClock, payload: { lines: [] } });

    await expect(readAs()).rejects.toThrow(
      `Outbox event ${eventId} (inventory.stock_moved.v1) does not fit its schema.`,
    );
  });

  it("#489 INT-T05 TC9 gives a branch user only the events of that user's branch", async () => {
    const here = await postEvent({ occurredAt: tenOClock });
    await postEvent({ occurredAt: tenOClock, onBranch: 1 });

    const events = await readAs(tenantBranchUser(home(), 0));

    expect(events.map((event) => event.eventId)).toEqual([here.eventId]);
  });
});
