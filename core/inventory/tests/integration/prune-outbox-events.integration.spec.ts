import { asc, eq } from 'drizzle-orm';
import { AuthErrorCode, permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { asUser, auditEntryProbe, expectNoRowChanged, useTestDatabase } from '@loomtiq/testing';
import { outboxEventSave } from '../../domain/permissions';
import { pruneOutboxEvents, type ExpiredOutboxEvent } from '../../index';
import { deleteOutboxEvents } from '../../infra/outbox-repository';
import { outboxEvent } from '../../infra/outbox-schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { branchId, callerOf, clerk, useFixtureDatabase } from './inventory-fixtures';
import { insertPostedEvent } from './outbox-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const cutOff = new Date('2026-09-01T00:00:00.000Z');
const daysBeforeCutOff = (days: number) => new Date(cutOff.getTime() - days * 86_400_000);
const GRANTED: ReadonlySet<string> = new Set([permissionKey(outboxEventSave)]);
/** As in `prune-outbox-events.ts`. */
const PAGE_EVENTS = 500;
const neverStop = new AbortController().signal;
const needNone = () => Promise.resolve(new Set<string>());

/** Posts one event for each instant, and returns their ids in the same order. */
const postEvents = (occurredAt: readonly Date[], onBranch: 0 | 1 = 0) =>
  asUser(database, clerk(), async (tx) => {
    const eventIds: string[] = [];
    for (const instant of occurredAt) {
      const event = { branchId: branchId(onBranch), occurredAt: instant };
      eventIds.push((await insertPostedEvent(tx, clerk(), event)).eventId);
    }
    return eventIds;
  });

const storedEventIds = () =>
  asUser(database, clerk(), async (tx) => {
    const rows = await tx
      .select({ id: outboxEvent.id })
      .from(outboxEvent)
      .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id));
    return rows.map(({ id }) => id);
  });

async function prune({
  limit = 1_000,
  neededEventIds = needNone,
  stop = neverStop,
  granted = GRANTED,
}: Partial<Parameters<typeof pruneOutboxEvents>[1]> & { granted?: ReadonlySet<string> } = {}) {
  const caller = await callerOf(clerk(), granted);
  return pruneOutboxEvents(caller, { postedBefore: cutOff, limit, neededEventIds, stop });
}

/** The audited fields of the one batch a test prunes. */
const auditedBatch = () =>
  asUser(database, clerk(), async (tx) => {
    const entries = await tx
      .select()
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entity, 'outbox_event'));
    return Object.fromEntries(entries.map(({ fieldName, afterValue }) => [fieldName, afterValue]));
  });

describe('pruning the outbox', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1337 TC1 TC5 deletes the events posted before the cut-off and keeps one posted at it', async () => {
    const [, atCutOff, newer] = await postEvents([
      daysBeforeCutOff(1),
      cutOff,
      daysBeforeCutOff(-1),
    ]);

    expect(await prune()).toEqual({ deleted: 1, kept: 0, stoppedAtLimit: false });
    expect(await storedEventIds()).toEqual([atCutOff, newer]);
  });

  it('#1337 TC2 keeps an event that a consumer still needs, told by its branch and instant', async () => {
    const [here] = await postEvents([daysBeforeCutOff(3)]);
    const [elsewhere] = await postEvents([daysBeforeCutOff(2)], 1);
    const asked: ExpiredOutboxEvent[] = [];

    const result = await prune({
      neededEventIds: (_tx, events) => {
        asked.push(...events);
        return Promise.resolve(new Set([elsewhere ?? '']));
      },
    });

    expect(result).toEqual({ deleted: 1, kept: 1, stoppedAtLimit: false });
    expect(await storedEventIds()).toEqual([elsewhere]);
    expect(asked).toEqual([
      { eventId: here, branchId: branchId(0), occurredAt: daysBeforeCutOff(3) },
      { eventId: elsewhere, branchId: branchId(1), occurredAt: daysBeforeCutOff(2) },
    ]);
  });

  it('#1337 TC6 goes past more than a page of needed events of one instant to newer ones', async () => {
    const needed = await postEvents(
      Array.from({ length: PAGE_EVENTS + 1 }, () => daysBeforeCutOff(2)),
    );
    await postEvents([daysBeforeCutOff(1)]);

    const result = await prune({ neededEventIds: () => Promise.resolve(new Set(needed)) });

    expect(result).toEqual({ deleted: 1, kept: PAGE_EVENTS + 1, stoppedAtLimit: false });
    expect(await storedEventIds()).toEqual([...needed].sort());
  });

  it('#1337 TC6 deletes the oldest up to the limit, and the next run goes on', async () => {
    const [, , third] = await postEvents([3, 2, 1].map(daysBeforeCutOff));

    expect(await prune({ limit: 2 })).toMatchObject({ deleted: 2, stoppedAtLimit: true });
    expect(await storedEventIds()).toEqual([third]);
    expect(await prune({ limit: 2 })).toMatchObject({ deleted: 1, stoppedAtLimit: false });
  });

  it.each([-1, 0, 1.5, Number.NaN])(
    '#1337 TC6 refuses the limit %s and deletes nothing',
    async (limit) => {
      const posted = await postEvents([daysBeforeCutOff(2), daysBeforeCutOff(1)]);

      await expect(prune({ limit })).rejects.toThrow(/must be a whole number from 1/);

      expect(await storedEventIds()).toEqual(posted);
    },
  );

  it('#1337 TC6 counts the pages before it towards the limit', async () => {
    const eventIds = await postEvents(
      Array.from({ length: PAGE_EVENTS + 2 }, (_, index) => daysBeforeCutOff(1_000 - index)),
    );

    expect(await prune({ limit: PAGE_EVENTS + 1 })).toEqual({
      deleted: PAGE_EVENTS + 1,
      kept: 0,
      stoppedAtLimit: true,
    });
    expect(await storedEventIds()).toEqual(eventIds.slice(-1));
  });

  it('#1337 TC6 ends after the batch in hand when it is stopped', async () => {
    await postEvents(Array.from({ length: PAGE_EVENTS + 1 }, () => daysBeforeCutOff(1)));

    expect(await prune({ stop: AbortSignal.abort() })).toEqual({
      deleted: PAGE_EVENTS,
      kept: 0,
      stoppedAtLimit: false,
    });
    expect(await storedEventIds()).toHaveLength(1);
  });

  it('#1337 TC8 deletes nothing when it cannot be told which events are needed', async () => {
    const eventIds = await postEvents([daysBeforeCutOff(1)]);

    await expect(
      prune({ neededEventIds: () => Promise.reject(new Error('no answer')) }),
    ).rejects.toThrow('no answer');
    expect(await storedEventIds()).toEqual(eventIds);
  });

  it('#1337 TC9 audits a batch with the number of events and the instants between which they were posted', async () => {
    await postEvents([3, 1, 2].map(daysBeforeCutOff));

    await prune();

    expect(await auditedBatch()).toMatchObject({
      events_deleted: 3,
      first_posted_at: daysBeforeCutOff(3).toISOString(),
      last_posted_at: daysBeforeCutOff(1).toISOString(),
    });
  });

  it('#1337 TC9 audits that nothing went when another replica was faster', async () => {
    const eventIds = await postEvents([daysBeforeCutOff(1)]);

    const result = await prune({
      neededEventIds: async () => {
        await asUser(database, clerk(), (tx) =>
          deleteOutboxEvents(tx, { eventIds, postedBefore: cutOff }),
        );
        return new Set();
      },
    });

    expect(result).toEqual({ deleted: 0, kept: 0, stoppedAtLimit: false });
    expect(await auditedBatch()).toMatchObject({ events_deleted: 0 });
  });
});

describe('who may delete an outbox event', () => {
  const deleted = (eventIds: readonly string[]) => async (tx: AppDatabase) =>
    (await deleteOutboxEvents(tx, { eventIds, postedBefore: cutOff })).length;

  beforeEach(async () => {
    await database.reset();
  });

  it('#1337 TC7 refuses a caller without the key', async () => {
    const eventIds = await postEvents([daysBeforeCutOff(1)]);

    await expect(prune({ granted: new Set() })).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
    expect(await storedEventIds()).toEqual(eventIds);
  });

  it('#1337 TC1 keeps a newer event also when its id is asked for', async () => {
    const eventIds = await postEvents([cutOff]);

    expect(await asUser(database, clerk(), deleted(eventIds))).toBe(0);
  });

  it("#1337 TC7 keeps another company and another branch from deleting a branch's event", async () => {
    const eventIds = await postEvents([daysBeforeCutOff(1)], 1);
    const otherCompany = database.fixture.tenants[1].users.corporate;
    const otherBranch = tenantBranchUser(homeTenant(database), 0);

    for (const user of [otherCompany, otherBranch]) {
      await expectNoRowChanged(
        database,
        user,
        clerk(),
        deleted(eventIds),
        (tx) => tx.$count(outboxEvent),
        1,
      );
    }
  });
});
