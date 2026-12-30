import { eq } from 'drizzle-orm';
import { qualityEventNames } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  auditEntryProbe,
  defineTenantIsolation,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { insertOutboxEvent } from '../../infra/outbox-repository';
import {
  addSupplierPeriodFigures,
  markEventsProjected,
} from '../../infra/supplier-period-repository';
import { supplierPeriodEvent, supplierPeriodStat } from '../../infra/supplier-period-schema';
import { insertDecisionEvent, insertLotResultEvent, seedRequest } from './outbox-fixture';
import { branchOf, database, home, stampFor } from './request-fixtures';
import { project, storedFigures } from './supplier-period-fixture';

const SUPPLIER = uuidv7();

const oneLot = (tenant: SeededTenant) => ({
  key: {
    branchId: branchOf(tenant, 0).id,
    supplierId: uuidv7(),
    itemClass: null,
    month: '2026-12-01',
    headlineMeasureCode: null,
  },
  added: {
    lotsInspected: 1,
    lotsRejected: 0,
    lotsDecided: 1,
    lotsPassedFirstTime: 1,
    lotsScored: 0,
    scoreTotal: '0',
  },
});

async function insertFigures(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const [id = ''] = (
    await addSupplierPeriodFigures(tx, stampFor(tenant), [oneLot(tenant)])
  ).values();
  return id;
}

/** The two-tenant suite of one of the two tables. */
function isolationOf(
  table: typeof supplierPeriodStat | typeof supplierPeriodEvent,
  name: string,
  insertRow: (tx: AppDatabase, tenant: SeededTenant) => Promise<string>,
): TenantIsolationSubject {
  return {
    name: `quality.${name}`,
    schema: 'quality',
    table: name,
    ownership: 'branch',
    insertOwn: insertRow,
    readById: async (tx, id) => {
      const [row] = await tx.select().from(table).where(eq(table.id, id));
      return row ?? null;
    },
    updateById: async (tx, id) => {
      const updated = await tx
        .update(table)
        .set({ version: 2 })
        .where(eq(table.id, id))
        .returning({ id: table.id });
      return updated.length;
    },
    insertForeign: async (tx, _actor, victim) => {
      await insertRow(tx, victim);
    },
  };
}

// #1797 TC4 passes the two-tenant suite
defineTenantIsolation(isolationOf(supplierPeriodStat, 'supplier_period_stat', insertFigures));
defineTenantIsolation(
  isolationOf(supplierPeriodEvent, 'supplier_period_event', async (tx, tenant) => {
    const eventId = uuidv7();
    await markEventsProjected(tx, stampFor(tenant), [
      {
        eventId,
        branchId: branchOf(tenant, 0).id,
        occurredAt: new Date(),
        supplierPeriodStatId: null,
      },
    ]);
    return eventId;
  }),
);

describe('projecting the supplier figures', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const asClerk = <Result>(run: (tx: AppDatabase) => Promise<Result>) =>
    asUser(database, home().users.corporate, run);

  /** Stores the events of a lot of the supplier: its result and, when named, its decision. */
  const storeLot = (
    result: Partial<Parameters<typeof insertLotResultEvent>[2]> = {},
    decision?: Partial<Parameters<typeof insertDecisionEvent>[2]>,
  ) =>
    asClerk(async (tx) => {
      const requestId = await seedRequest(tx, home());
      const lot = { supplierId: SUPPLIER, itemClass: 'fabric', ...result, requestId };
      await insertLotResultEvent(tx, home(), lot);
      if (decision) {
        await insertDecisionEvent(tx, home(), { ...lot, ...decision, requestId });
      }
      return requestId;
    });

  it('#1797 TC1 projects a lot', async () => {
    await storeLot({ headline: { code: 'score', value: '12.5' } }, { action: 'release' });
    await storeLot({ headline: { code: 'score', value: '30.25' } }, { action: 'reject' });
    await storeLot({ headline: null });
    await storeLot({ businessDate: '2026-11-30' });

    expect(await project(home())).toBe(6);

    const row = { supplierId: SUPPLIER, itemClass: 'fabric' };
    expect(await storedFigures(home())).toEqual([
      {
        ...row,
        month: '2026-11-01',
        headlineMeasureCode: 'score',
        lotsInspected: 1,
        lotsRejected: 0,
        lotsDecided: 0,
        lotsPassedFirstTime: 0,
        lotsScored: 1,
        scoreTotal: '12.500000',
      },
      {
        ...row,
        month: '2026-12-01',
        headlineMeasureCode: 'score',
        lotsInspected: 2,
        lotsRejected: 1,
        lotsDecided: 2,
        lotsPassedFirstTime: 1,
        lotsScored: 2,
        scoreTotal: '42.750000',
      },
      {
        ...row,
        month: '2026-12-01',
        headlineMeasureCode: null,
        lotsInspected: 1,
        lotsRejected: 0,
        lotsDecided: 0,
        lotsPassedFirstTime: 0,
        lotsScored: 0,
        scoreTotal: '0.000000',
      },
    ]);
  });

  it('#1797 TC1 books a later decision on the month of the result', async () => {
    const requestId = await storeLot();
    await project(home());
    await asClerk((tx) =>
      insertDecisionEvent(tx, home(), {
        requestId,
        supplierId: SUPPLIER,
        action: 'reject',
        businessDate: '2027-01-04',
      }),
    );
    await project(home());
    expect(await storedFigures(home())).toMatchObject([
      { month: '2026-12-01', lotsInspected: 1, lotsDecided: 1, lotsRejected: 1 },
    ]);
  });

  it('#1797 TC2 counts an event once, also when two passes run at the same time', async () => {
    for (let lots = 0; lots < 3; lots += 1) {
      await storeLot({}, { action: 'release' });
    }
    await Promise.all([project(home()), project(home()), project(home())]);
    const figures = await storedFigures(home());
    expect(figures).toMatchObject([{ lotsInspected: 3, lotsDecided: 3, scoreTotal: '37.500000' }]);

    expect(await project(home())).toBe(0);
    expect(await storedFigures(home())).toEqual(figures);
  });

  it('#1797 TC2 finds an event that was stored after a newer one', async () => {
    await storeLot({ occurredAt: '2026-12-01T09:00:00.000Z' });
    await project(home());
    await storeLot({ occurredAt: '2026-12-01T08:59:00.000Z' });
    expect(await project(home())).toBe(1);
    expect(await storedFigures(home())).toMatchObject([{ lotsInspected: 2 }]);
  });

  it('#1797 TC2 projects more events than one batch holds', async () => {
    await asClerk(async (tx) => {
      for (let lots = 0; lots < 201; lots += 1) {
        const requestId = await seedRequest(tx, home());
        await insertLotResultEvent(tx, home(), { requestId, supplierId: SUPPLIER });
      }
    });
    expect(await project(home())).toBe(201);
    expect(await storedFigures(home())).toMatchObject([{ lotsInspected: 201 }]);
    const audited = await asClerk((tx) =>
      tx
        .select({ field: auditEntryProbe.fieldName, after: auditEntryProbe.afterValue })
        .from(auditEntryProbe)
        .where(eq(auditEntryProbe.entity, 'supplier_period_stat')),
    );
    expect(audited.filter(({ field }) => field === 'events_projected')).toHaveLength(2);
  });

  it('#1797 TC3 leaves out what no supplier sent', async () => {
    await storeLot({ supplierId: null }, { action: 'reject' });
    expect(await project(home())).toBe(2);
    expect(await storedFigures(home())).toEqual([]);
    expect(await project(home())).toBe(0);
  });

  it('#1797 names an event that does not fit its contract, and projects nothing of its batch', async () => {
    await storeLot();
    const eventId = uuidv7();
    await asClerk(async (tx) =>
      insertOutboxEvent(tx, stampFor(home()), {
        id: eventId,
        branchId: branchOf(home(), 0).id,
        eventName: qualityEventNames.lotResultRecorded,
        requestId: await seedRequest(tx, home()),
        payload: { eventId },
      }),
    );
    await expect(project(home())).rejects.toThrow(eventId);
    expect(await storedFigures(home())).toEqual([]);
  });
});
