import { eq } from 'drizzle-orm';
import { qualityEventNames } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, defineAppendOnlyTenantIsolation, expectPostgres } from '@loomtiq/testing';
import { findOutboxEvents, insertOutboxEvent } from '../../infra/outbox-repository';
import { outboxEvent } from '../../infra/outbox-schema';
import { insertDecisionEvent, insertLotResultEvent, seedRequest } from './outbox-fixture';
import { branchOf, database, home, stampFor } from './request-fixtures';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

const corporate = () => home().users.corporate;
const asClerk = <Result>(run: (tx: AppDatabase) => Promise<Result>) =>
  asUser(database, corporate(), run);

// #1794 TC1 passes the two-tenant suite
defineAppendOnlyTenantIsolation({
  name: 'quality.outbox_event',
  schema: 'quality',
  table: 'outbox_event',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const requestId = await seedRequest(tx, tenant);
    return (await insertLotResultEvent(tx, tenant, { requestId })).eventId;
  },
  readById: async (tx, id) => {
    const [row] = await tx.select().from(outboxEvent).where(eq(outboxEvent.id, id));
    return row ?? null;
  },
  attemptUpdateById: (tx, id) =>
    tx
      .update(outboxEvent)
      .set({ eventName: qualityEventNames.dispositionPosted })
      .where(eq(outboxEvent.id, id))
      .returning({ id: outboxEvent.id }),
  // The request does not exist: the policy must refuse the row before the foreign key does.
  insertForeign: async (tx, _actor, victim) => {
    await insertLotResultEvent(tx, victim, { requestId: uuidv7() });
  },
});

describe('the outbox of quality', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1794 TC2 reads the events in order', async () => {
    const instants = ['09:00:00', '09:00:00', '08:00:00'].map((time) => `2026-12-01T${time}.000Z`);
    const events = await asClerk(async (tx) => {
      const stored = [];
      for (const occurredAt of instants) {
        const requestId = await seedRequest(tx, home());
        stored.push(await insertLotResultEvent(tx, home(), { requestId, occurredAt }));
      }
      return stored;
    });
    const [nine, alsoNine, earliest] = events.map(({ eventId }) => eventId);
    // Events of one instant come in the order of their ids.
    const [first, second] = [nine, alsoNine].sort();

    const { page, rest, none } = await asClerk(async (tx) => {
      const read = await findOutboxEvents(tx, { after: null, limit: 2 });
      const next = await findOutboxEvents(tx, { after: read.at(-1) ?? null, limit: 2 });
      return {
        page: read,
        rest: next,
        none: await findOutboxEvents(tx, { after: next.at(-1) ?? null, limit: 2 }),
      };
    });

    expect(page.map(({ id }) => id)).toEqual([earliest, first]);
    expect(rest.map(({ id }) => id)).toEqual([second]);
    expect(rest[0]?.payload).toEqual(events.find(({ eventId }) => eventId === second));
    expect(none).toEqual([]);
  });

  it('#1794 TC2 a request has one result event and one decision event', async () => {
    const requestId = await asClerk(async (tx) => {
      const id = await seedRequest(tx, home());
      await insertLotResultEvent(tx, home(), { requestId: id });
      await insertDecisionEvent(tx, home(), { requestId: id });
      return id;
    });

    await expectPostgres(UNIQUE_VIOLATION, () =>
      asClerk((tx) => insertLotResultEvent(tx, home(), { requestId })),
    );
  });

  it('#1794 refuses an event of an unknown name or an unknown request', async () => {
    const insertAs = (eventName: string, requestId: string) =>
      asClerk((tx) =>
        insertOutboxEvent(tx, stampFor(home()), {
          id: uuidv7(),
          branchId: branchOf(home(), 0).id,
          eventName,
          requestId,
          payload: {},
        }),
      );
    const requestId = await asClerk((tx) => seedRequest(tx, home()));

    await expectPostgres(CHECK_VIOLATION, () => insertAs('quality.unknown.v1', requestId));
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      insertAs(qualityEventNames.lotResultRecorded, uuidv7()),
    );
  });
});
