import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import { applyItemChange } from '../../index';
import {
  stockCount,
  stockCountItem,
  stockCountLine,
  stockCountLocation,
} from '../../infra/stock-count-schema';
import { internStockKey } from '../../infra/stock-key-repository';
import { homeTenant, tenantBranchId } from './branch-fixture';
import { sampleItem } from './item-copy-fixtures';
import { availableOwnKey, placeStorageBin, writeStamp } from './stock-seed';
import { readIndexDefinition } from './stock-count-index.sql-escape';

const database = useTestDatabase();
const home = () => homeTenant(database);

/** Two storage places with one stock key each, on one branch. */
interface Scope {
  tenant: SeededTenant;
  user: SeededUser;
  branchId: string;
  itemId: string;
  locationIds: [string, string];
  stockKeyIds: [string, string];
}

async function seedScope(
  tx: AppDatabase,
  tenant: SeededTenant,
  branchIndex: 0 | 1,
): Promise<Scope> {
  const user = tenant.users.corporate;
  const branchId = tenantBranchId(tenant, branchIndex);
  const item = sampleItem({ code: `item_a_${uuidv7().slice(-6)}` });
  await applyItemChange({ tx, tenantId: tenant.id, change: { item, variant: null } });
  const locationIds: [string, string] = [uuidv7(), uuidv7()];
  const stockKeyIds: string[] = [];
  for (const locationId of locationIds) {
    await placeStorageBin(tx, {
      id: locationId,
      tenantId: tenant.id,
      actorId: user.id,
      branchId,
      code: `STO-${locationId.slice(-6)}`,
      name: 'Storage',
    });
    const key = await internStockKey(
      tx,
      writeStamp(user),
      availableOwnKey({ branchId, itemId: item.id, locationId }),
    );
    stockKeyIds.push(key.id);
  }
  const [firstKeyId, secondKeyId] = stockKeyIds;
  if (!firstKeyId || !secondKeyId) {
    throw new Error('the scope needs two stock keys');
  }
  return {
    tenant,
    user,
    branchId,
    itemId: item.id,
    locationIds,
    stockKeyIds: [firstKeyId, secondKeyId],
  };
}

function stamp(scope: Scope) {
  return {
    tenantId: scope.tenant.id,
    branchId: scope.branchId,
    createdBy: scope.user.id,
    updatedBy: scope.user.id,
  };
}

const openedAt = new Date('2026-12-14T08:00:00Z');

async function insertCount(
  tx: AppDatabase,
  scope: Scope,
  overrides: Partial<typeof stockCount.$inferInsert> = {},
): Promise<string> {
  const id = overrides.id ?? uuidv7();
  await tx.insert(stockCount).values({
    ...stamp(scope),
    id,
    number: `CNT-${id.slice(-6)}`,
    state: 'counting',
    blind: false,
    openedOn: '2026-12-14',
    frozenAt: openedAt,
    openedByName: 'Sample Clerk',
    ...overrides,
  });
  return id;
}

async function insertPlace(
  tx: AppDatabase,
  scope: Scope,
  place: Partial<typeof stockCountLocation.$inferInsert> & {
    stockCountId: string;
    locationId: string;
  },
): Promise<string> {
  const id = place.id ?? uuidv7();
  await tx.insert(stockCountLocation).values({
    ...stamp(scope),
    id,
    named: true,
    freezing: true,
    ...place,
  });
  return id;
}

async function insertCountItem(
  tx: AppDatabase,
  scope: Scope,
  stockCountId: string,
): Promise<string> {
  const id = uuidv7();
  await tx
    .insert(stockCountItem)
    .values({ ...stamp(scope), id, stockCountId, itemId: scope.itemId });
  return id;
}

async function insertLine(
  tx: AppDatabase,
  scope: Scope,
  line: Partial<typeof stockCountLine.$inferInsert> & { stockCountId: string },
): Promise<string> {
  const id = line.id ?? uuidv7();
  await tx.insert(stockCountLine).values({
    ...stamp(scope),
    id,
    lineNo: 1,
    stockKeyId: scope.stockKeyIds[0],
    expectedBase: '12.5',
    ...line,
  });
  return id;
}

const counted = {
  countedValue: '12',
  countedUnit: 'EA',
  countedBase: '12',
  countedById: uuidv7(),
  countedByName: 'Sample Counter',
  countedAt: openedAt,
};

/** A whole count: two places, one item, two lines. Returns the id of each row. */
async function insertWholeCount(tx: AppDatabase, scope: Scope) {
  const countId = await insertCount(tx, scope);
  return {
    countId,
    placeId: await insertPlace(tx, scope, {
      stockCountId: countId,
      locationId: scope.locationIds[0],
    }),
    secondPlaceId: await insertPlace(tx, scope, {
      stockCountId: countId,
      locationId: scope.locationIds[1],
      named: false,
    }),
    itemRowId: await insertCountItem(tx, scope, countId),
    lineId: await insertLine(tx, scope, { stockCountId: countId }),
    secondLineId: await insertLine(tx, scope, {
      stockCountId: countId,
      lineNo: 2,
      stockKeyId: scope.stockKeyIds[1],
      expectedBase: '3',
    }),
  };
}

defineTenantIsolation({
  name: 'inventory.stock_count',
  schema: 'inventory',
  table: 'stock_count',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => insertCount(tx, await seedScope(tx, tenant, 0)),
  readById: async (tx, id) =>
    (await tx.select().from(stockCount).where(eq(stockCount.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(stockCount)
        .set({ note: 'Touched' })
        .where(eq(stockCount.id, id))
        .returning({ id: stockCount.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertCount(tx, await seedScope(tx, victim, 0));
  },
});

defineTenantIsolation({
  name: 'inventory.stock_count_location',
  schema: 'inventory',
  table: 'stock_count_location',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const scope = await seedScope(tx, tenant, 0);
    return insertPlace(tx, scope, {
      stockCountId: await insertCount(tx, scope),
      locationId: scope.locationIds[0],
    });
  },
  readById: async (tx, id) =>
    (await tx.select().from(stockCountLocation).where(eq(stockCountLocation.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(stockCountLocation)
        .set({ freezing: false })
        .where(eq(stockCountLocation.id, id))
        .returning({ id: stockCountLocation.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    const scope = await seedScope(tx, victim, 0);
    await insertPlace(tx, scope, {
      stockCountId: await insertCount(tx, scope),
      locationId: scope.locationIds[0],
    });
  },
});

defineAppendOnlyTenantIsolation({
  name: 'inventory.stock_count_item',
  schema: 'inventory',
  table: 'stock_count_item',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const scope = await seedScope(tx, tenant, 0);
    return insertCountItem(tx, scope, await insertCount(tx, scope));
  },
  readById: async (tx, id) =>
    (await tx.select().from(stockCountItem).where(eq(stockCountItem.id, id)))[0] ?? null,
  attemptUpdateById: async (tx, id) =>
    tx.update(stockCountItem).set({ itemId: uuidv7() }).where(eq(stockCountItem.id, id)),
  insertForeign: async (tx, _actor, victim) => {
    const scope = await seedScope(tx, victim, 0);
    await insertCountItem(tx, scope, await insertCount(tx, scope));
  },
});

defineTenantIsolation({
  name: 'inventory.stock_count_line',
  schema: 'inventory',
  table: 'stock_count_line',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => {
    const scope = await seedScope(tx, tenant, 0);
    return insertLine(tx, scope, { stockCountId: await insertCount(tx, scope) });
  },
  readById: async (tx, id) =>
    (await tx.select().from(stockCountLine).where(eq(stockCountLine.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(stockCountLine)
        .set({ ...counted })
        .where(eq(stockCountLine.id, id))
        .returning({ id: stockCountLine.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    const scope = await seedScope(tx, victim, 0);
    await insertLine(tx, scope, { stockCountId: await insertCount(tx, scope) });
  },
});

describe('inventory stock count tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('CNT-T01 TC1 stores a count with two places, one item and two lines with exact decimals', async () => {
    const scope = await asUser(database, home().users.corporate, (tx) => seedScope(tx, home(), 0));
    const ids = await asUser(database, scope.user, (tx) => insertWholeCount(tx, scope));
    const lines = await asUser(database, scope.user, (tx) =>
      tx.select().from(stockCountLine).where(eq(stockCountLine.stockCountId, ids.countId)),
    );
    expect(lines.map((line) => [line.lineNo, line.expectedBase, line.countedBase]).sort()).toEqual([
      [1, '12.500000', null],
      [2, '3.000000', null],
    ]);
    const places = await asUser(database, scope.user, (tx) =>
      tx
        .select({ named: stockCountLocation.named, freezing: stockCountLocation.freezing })
        .from(stockCountLocation)
        .where(eq(stockCountLocation.stockCountId, ids.countId)),
    );
    expect(places.map((place) => place.named).sort()).toEqual([false, true]);
    expect(places.every((place) => place.freezing)).toBe(true);
  });

  const cases: ReadonlyArray<{
    name: string;
    sqlState: string;
    run: (tx: AppDatabase, scope: Scope) => Promise<unknown>;
  }> = [
    {
      name: 'a cancelled count with no reason',
      sqlState: '23514',
      run: (tx, scope) => insertCount(tx, scope, { state: 'cancelled', cancelReasonCode: null }),
    },
    {
      name: 'a posted count with no posted_on',
      sqlState: '23514',
      run: (tx, scope) =>
        insertCount(tx, scope, {
          state: 'posted',
          finishedAt: openedAt,
          postedOn: null,
          postedAt: openedAt,
          postedByName: 'Sample Approver',
        }),
    },
    {
      name: 'a counting count with a movement id',
      sqlState: '23514',
      run: (tx, scope) => insertCount(tx, scope, { postedMovementIds: [uuidv7()] }),
    },
    {
      name: 'a review count that was never finished',
      sqlState: '23514',
      run: (tx, scope) => insertCount(tx, scope, { state: 'review', finishedAt: null }),
    },
    {
      name: 'a note over 500 characters',
      sqlState: '23514',
      run: (tx, scope) => insertCount(tx, scope, { note: 'x'.repeat(501) }),
    },
    {
      name: 'a line with a counted value but no counter',
      sqlState: '23514',
      run: async (tx, scope) =>
        insertLine(tx, scope, {
          stockCountId: await insertCount(tx, scope),
          ...counted,
          countedById: null,
        }),
    },
    {
      name: 'a line with an expected base of 0',
      sqlState: '23514',
      run: async (tx, scope) =>
        insertLine(tx, scope, { stockCountId: await insertCount(tx, scope), expectedBase: '0' }),
    },
    {
      name: 'the same stock key twice on one count',
      sqlState: '23505',
      run: async (tx, scope) => {
        const countId = await insertCount(tx, scope);
        await insertLine(tx, scope, { stockCountId: countId });
        await insertLine(tx, scope, { stockCountId: countId, lineNo: 2 });
      },
    },
  ];

  it.each(cases)('CNT-T01 TC2 refuses $name', async ({ sqlState, run }) => {
    const scope = await asUser(database, home().users.corporate, (tx) => seedScope(tx, home(), 0));
    await expectPostgres(sqlState, () => asUser(database, scope.user, (tx) => run(tx, scope)));
  });

  it('CNT-T01 TC3 accepts a posted count with no movement ids and keeps three ids in order', async () => {
    const scope = await asUser(database, home().users.corporate, (tx) => seedScope(tx, home(), 0));
    const posted = {
      state: 'posted',
      finishedAt: openedAt,
      postedOn: '2026-12-14',
      postedAt: openedAt,
      postedByName: 'Sample Approver',
    };
    const movementIds = [uuidv7(), uuidv7(), uuidv7()];
    const [withoutIds, withIds] = await asUser(database, scope.user, async (tx) => [
      await insertCount(tx, scope, posted),
      await insertCount(tx, scope, { ...posted, postedMovementIds: movementIds }),
    ]);
    const rows = await asUser(database, scope.user, (tx) => tx.select().from(stockCount));
    expect(rows.find((row) => row.id === withoutIds)?.postedMovementIds).toEqual([]);
    expect(rows.find((row) => row.id === withIds)?.postedMovementIds).toEqual(movementIds);
  });

  it('CNT-T01 TC4 lets the application role turn freezing off but not change or delete a count item', async () => {
    const scope = await asUser(database, home().users.corporate, (tx) => seedScope(tx, home(), 0));
    const ids = await asUser(database, scope.user, (tx) => insertWholeCount(tx, scope));
    const released = await asUser(database, scope.user, (tx) =>
      tx
        .update(stockCountLocation)
        .set({ freezing: false })
        .where(eq(stockCountLocation.stockCountId, ids.countId))
        .returning({ freezing: stockCountLocation.freezing }),
    );
    expect(released).toEqual([{ freezing: false }, { freezing: false }]);
    await expectPostgres('42501', () =>
      asUser(database, scope.user, (tx) =>
        tx.delete(stockCountItem).where(eq(stockCountItem.id, ids.itemRowId)),
      ),
    );
    const kept = await asUser(database, scope.user, (tx) =>
      tx
        .select({ id: stockCountItem.id })
        .from(stockCountItem)
        .where(eq(stockCountItem.stockCountId, ids.countId)),
    );
    expect(kept).toEqual([{ id: ids.itemRowId }]);
  });

  it('CNT-T01 TC5 indexes only the freezing places', async () => {
    const definition = await readIndexDefinition(
      database.adminUrl,
      'stock_count_location_freezing_idx',
    );
    expect(definition).toContain('(tenant_id, location_id)');
    expect(definition).toContain('WHERE freezing');
  });
});
