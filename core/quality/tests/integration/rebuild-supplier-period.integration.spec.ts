import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, type SeededTenant } from '@loomtiq/testing';
import { rebuildSupplierPeriods } from '../../application/rebuild-supplier-period';
import { supplierPeriodStat } from '../../infra/supplier-period-schema';
import { insertDecisionEvent, insertLotResultEvent, seedRequest } from './outbox-fixture';
import { callerOf, database, home } from './request-fixtures';
import { neverStop, project, PROJECTOR_GRANTED, storedFigures } from './supplier-period-fixture';

const LOTS = 110;
const SUPPLIERS = [uuidv7(), uuidv7(), uuidv7()];
const ACTIONS = ['release', 'reject', 'partial_release', 'inspect_more'] as const;
const MONTHS = ['2026-11-30', '2026-12-01', '2026-12-31'];
const LOCKED_WITHIN = { timeout: 10_000, interval: 25 };

describe('making the supplier figures again', () => {
  beforeEach(async () => {
    await database.reset();
  });

  /** Stores two events for each lot, over three suppliers, three days and every action. */
  const storeLots = (tenant: SeededTenant, lots: number) =>
    asUser(database, tenant.users.corporate, async (tx) => {
      for (let place = 0; place < lots; place += 1) {
        const requestId = await seedRequest(tx, tenant);
        const lot = {
          requestId,
          supplierId: SUPPLIERS[place % SUPPLIERS.length] ?? null,
          itemClass: place % 2 === 0 ? 'fabric' : null,
          businessDate: MONTHS[place % MONTHS.length] ?? '',
        };
        await insertLotResultEvent(tx, tenant, {
          ...lot,
          headline: place % 5 === 0 ? null : { code: 'score', value: `${place}.25` },
        });
        await insertDecisionEvent(tx, tenant, {
          ...lot,
          action: ACTIONS[place % ACTIONS.length] ?? 'release',
        });
      }
    });

  async function rebuild(tenant: SeededTenant, stop = neverStop): Promise<number> {
    const caller = await callerOf(tenant.users.corporate, PROJECTOR_GRANTED);
    return rebuildSupplierPeriods(caller, stop);
  }

  it('#1804 TC1 gives the same figures as the live projection', async () => {
    await storeLots(home(), LOTS);
    await project(home());
    const before = await storedFigures(home());
    expect(before.length).toBeGreaterThan(1);

    expect(await rebuild(home())).toBe(2 * LOTS);

    expect(await storedFigures(home())).toEqual(before);
  });

  it('#1804 TC2 can be run again after it stopped half way', async () => {
    await storeLots(home(), LOTS);
    await project(home());
    const before = await storedFigures(home());
    const stopped = new AbortController();
    stopped.abort();

    expect(await rebuild(home(), stopped.signal)).toBeLessThan(2 * LOTS);
    expect(await storedFigures(home())).not.toEqual(before);

    await rebuild(home());
    expect(await storedFigures(home())).toEqual(before);
  });

  it('#1804 TC1 counts no event twice when a projection runs at the same time', async () => {
    await storeLots(home(), 12);
    await project(home());
    const before = await storedFigures(home());

    await Promise.all([rebuild(home()), project(home()), project(home())]);

    await project(home());
    expect(await storedFigures(home())).toEqual(before);
  });

  const storeLotOf = (itemClass: string) =>
    asUser(database, home().users.corporate, async (tx) => {
      const requestId = await seedRequest(tx, home());
      await insertLotResultEvent(tx, home(), { requestId, supplierId: SUPPLIERS[0], itemClass });
    });

  /** The row of an item class when no other transaction holds it, locked by `tx`; else nothing. */
  const lockIfFree = (tx: AppDatabase, itemClass: string) =>
    tx
      .select({ itemClass: supplierPeriodStat.itemClass })
      .from(supplierPeriodStat)
      .where(eq(supplierPeriodStat.itemClass, itemClass))
      .for('update', { skipLocked: true });

  const freeRowsOf = (itemClass: string) =>
    asUser(database, home().users.corporate, (tx) => lockIfFree(tx, itemClass));

  it.each([
    { name: 'the regular projection', run: () => project(home()) },
    { name: 'a rebuild', run: () => rebuild(home()) },
  ])('#2477 TC1 $name locks "knit" before "knit rib"', async ({ run }) => {
    const [first, held, last] = ['cotton', 'knit', 'knit rib'] as const;
    for (const itemClass of [last, held, first]) {
      await storeLotOf(itemClass);
    }
    await project(home());
    for (const itemClass of [last, held, first]) {
      await storeLotOf(itemClass);
    }

    let waiting: Promise<unknown> = Promise.resolve();
    await asUser(database, home().users.corporate, async (tx) => {
      expect(await lockIfFree(tx, held)).toHaveLength(1);
      waiting = run();
      await vi.waitFor(async () => {
        expect(await freeRowsOf(first)).toEqual([]);
      }, LOCKED_WITHIN);
      // It waits for "knit" now, and holds nothing that comes after it.
      expect(await freeRowsOf(last)).toHaveLength(1);
    });
    await waiting;

    await project(home());
    const figures = await storedFigures(home());
    expect(figures.map(({ lotsInspected }) => lotsInspected)).toEqual([2, 2, 2]);
  });

  it('#1804 TC3 rebuilds one tenant', async () => {
    const [, neighbour] = database.fixture.tenants;
    if (!neighbour) {
      throw new Error('the fixture needs a second tenant');
    }
    await storeLots(neighbour, 3);
    await project(neighbour);
    const before = await storedFigures(neighbour);
    expect(before).not.toEqual([]);

    await rebuild(home());

    expect(await storedFigures(neighbour)).toEqual(before);
  });
});
