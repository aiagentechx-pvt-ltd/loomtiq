import { eq } from 'drizzle-orm';
import { inventoryEventNames } from '@loomtiq/contracts';
import { createDatabase, createPool, uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  expectCheckViolation,
  expectHidden,
  expectPostgres,
  useTestDatabase,
} from '@loomtiq/testing';
import { outboxEvent } from '../../infra/outbox-schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { insertOutboxEvent, insertPostedEvent, insertSampleMovement } from './outbox-fixture';

const database = useTestDatabase();
const home = () => homeTenant(database);
const corporate = () => home().users.corporate;
const branch = (index: 0 | 1) => tenantBranchId(home(), index);

async function eventById(tx: AppDatabase, id: string) {
  const [row] = await tx.select().from(outboxEvent).where(eq(outboxEvent.id, id));
  return row ?? null;
}

function setOrderingKey(tx: AppDatabase, id: string) {
  return tx
    .update(outboxEvent)
    .set({ orderingKey: uuidv7() })
    .where(eq(outboxEvent.id, id))
    .returning({ id: outboxEvent.id });
}

// #489 INT-T05 TC4
defineAppendOnlyTenantIsolation({
  name: 'inventory.outbox_event',
  schema: 'inventory',
  table: 'outbox_event',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const branchId = tenantBranchId(tenant, 0);
    return (await insertPostedEvent(tx, tenant.users.corporate, { branchId })).eventId;
  },
  readById: eventById,
  attemptUpdateById: setOrderingKey,
  // The movement does not exist: the policy must refuse the row before the foreign key does.
  insertForeign: async (tx, _actor, victim) => {
    await insertOutboxEvent(tx, victim.users.corporate, {
      branchId: tenantBranchId(victim, 0),
      movementId: uuidv7(),
    });
  },
});

describe('outbox event table', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#489 INT-T05 TC1 stores an event for a movement and reads it back unchanged', async () => {
    const { eventId, movementId, payload } = await asUser(database, corporate(), (tx) =>
      insertPostedEvent(tx, corporate(), { branchId: branch(0) }),
    );

    expect(await asUser(database, corporate(), (tx) => eventById(tx, eventId))).toMatchObject({
      id: eventId,
      branchId: branch(0),
      eventName: inventoryEventNames.stockMoved,
      movementId,
      orderingKey: movementId,
      payload,
      version: 1,
      createdBy: corporate().id,
    });
  });

  it('#489 INT-T05 TC2 refuses an unknown event name', async () => {
    await expectPostgres('23514', () =>
      asUser(database, corporate(), (tx) =>
        insertPostedEvent(tx, corporate(), {
          branchId: branch(0),
          eventName: 'inventory.unknown.v1',
        }),
      ),
    );
  });

  it('#489 INT-T05 TC2 refuses a movement that does not exist or is of another branch', async () => {
    const elsewhere = await asUser(database, corporate(), (tx) =>
      insertSampleMovement(tx, corporate(), branch(1)),
    );

    for (const movementId of [uuidv7(), elsewhere]) {
      await expectPostgres('23503', () =>
        asUser(database, corporate(), (tx) =>
          insertOutboxEvent(tx, corporate(), { branchId: branch(0), movementId }),
        ),
      );
    }
  });

  it('#489 INT-T05 TC2 takes one event of each name per movement and refuses a second', async () => {
    const statusChanged = { branchId: branch(0), eventName: inventoryEventNames.statusChanged };
    const movementId = await asUser(database, corporate(), async (tx) => {
      const posted = await insertPostedEvent(tx, corporate(), { branchId: branch(0) });
      await insertOutboxEvent(tx, corporate(), { ...statusChanged, movementId: posted.movementId });
      return posted.movementId;
    });

    await expectPostgres('23505', () =>
      asUser(database, corporate(), (tx) =>
        insertOutboxEvent(tx, corporate(), { ...statusChanged, movementId }),
      ),
    );
  });

  it('#489 INT-T05 TC3 refuses an update and a delete by the application and by the admin', async () => {
    const { eventId } = await asUser(database, corporate(), (tx) =>
      insertPostedEvent(tx, corporate(), { branchId: branch(0) }),
    );
    const deleteEvent = (db: AppDatabase) =>
      db.delete(outboxEvent).where(eq(outboxEvent.id, eventId));

    await expectPostgres('42501', () =>
      asUser(database, corporate(), (tx) => setOrderingKey(tx, eventId)),
    );
    await expectPostgres('42501', () => asUser(database, corporate(), deleteEvent));

    const adminPool = createPool(database.adminUrl);
    try {
      const admin = createDatabase(adminPool);
      await expectPostgres('55000', () => setOrderingKey(admin, eventId));
      await expectPostgres('55000', () => deleteEvent(admin));
    } finally {
      await adminPool.end();
    }
  });

  it("#489 INT-T05 TC5 keeps a branch user out of another branch's events", async () => {
    const [user, otherUser] = [tenantBranchUser(home(), 0), tenantBranchUser(home(), 1)];
    const { eventId, movementId } = await asUser(database, corporate(), (tx) =>
      insertPostedEvent(tx, corporate(), { branchId: branch(1) }),
    );

    await expectHidden(database, user, (tx) => eventById(tx, eventId));
    expect(await asUser(database, otherUser, (tx) => eventById(tx, eventId))).not.toBeNull();
    await expectCheckViolation(() =>
      asUser(database, user, (tx) =>
        insertOutboxEvent(tx, user, {
          branchId: branch(1),
          movementId,
          eventName: inventoryEventNames.statusChanged,
        }),
      ),
    );
  });
});
