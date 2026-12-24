import { and, eq } from 'drizzle-orm';
import { documentNumberErrors, itemMasterMessages, stockCountErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  asUser,
  auditEntryProbe,
  countingDatabase,
  useTestDatabase,
  type CountingDatabase,
} from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { openStockCountCommand, receiveStockCommand } from '../../index';
import { InventoryRefusal } from '../../application/line-support';
import type { InventoryPorts } from '../../application/ports';
import {
  stockCount,
  stockCountItem,
  stockCountLine,
  stockCountLocation,
} from '../../infra/stock-count-schema';
import { location } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  applyShortLockTimeout,
  holdBalanceForUpdate,
  lockBalanceNowait,
  postingPoolWithShortLockTimeout,
} from './count-freeze-lock.sql-escape';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { insertStockCount, placeCodeOf, seedStockCountSeries } from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const BUSINESS_DATE = '2026-12-14';
const COUNT_SAVE = new Set(['inventory.stock-count.save']);

let counting: CountingDatabase;

beforeAll(async () => {
  counting = countingDatabase(database.appUrl, 2);
  await seedStockCountSeries(database);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedStockCountSeries(database);
});

function countPorts(maxLines?: number): InventoryPorts {
  if (maxLines === undefined) {
    return ports;
  }
  return { ...ports, stockCountRules: () => ({ maxLines }) };
}

function openCommand(factoryPorts: InventoryPorts = ports) {
  return openStockCountCommand({ branchId: branchId(), ports: factoryPorts });
}

async function runOpen(
  body: unknown,
  options: {
    granted?: ReadonlySet<string>;
    factoryPorts?: InventoryPorts;
    db?: CountingDatabase['db'];
  } = {},
) {
  const caller = await callerOf(clerk(), options.granted ?? COUNT_SAVE);
  return executeCommand(
    options.db === undefined ? caller : { ...caller, db: options.db },
    openCommand(options.factoryPorts ?? ports),
    body,
  );
}

function openBody(locationIds: readonly string[], overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    locationIds: [...locationIds],
    itemIds: [],
    blind: false,
    ...overrides,
  };
}

async function receiveAt(itemId: string, locationId: string, value: string) {
  const received = await receiveStockAt(itemId, locationId, qty(value, UNIT));
  return received.data.lines[0]?.toStockKeyId ?? '';
}

async function storedCount(id: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(stockCount).where(eq(stockCount.id, id)),
  );
  return row;
}

async function storedLines(stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select()
      .from(stockCountLine)
      .where(eq(stockCountLine.stockCountId, stockCountId))
      .orderBy(stockCountLine.lineNo),
  );
}

async function storedPlaces(stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx.select().from(stockCountLocation).where(eq(stockCountLocation.stockCountId, stockCountId)),
  );
}

async function storedItems(stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx.select().from(stockCountItem).where(eq(stockCountItem.stockCountId, stockCountId)),
  );
}

async function auditRowsOf(stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName })
      .from(auditEntryProbe)
      .where(
        and(eq(auditEntryProbe.entityId, stockCountId), eq(auditEntryProbe.entity, 'stock_count')),
      ),
  );
}

async function expectRefusal(
  attempt: Promise<unknown>,
  code: string,
  detailParts: readonly string[] = [],
): Promise<void> {
  try {
    await attempt;
    expect.fail(`expected ${code}`);
  } catch (error) {
    if (error instanceof InventoryRefusal) {
      expect(error.refusalCode).toBe(code);
      const detail = error.fields?.[0]?.message ?? '';
      for (const part of detailParts) {
        expect(detail).toContain(part);
      }
      return;
    }
    throw error;
  }
}

async function placeWithTwoKeys() {
  const placeId = await seedLocation('storage');
  const firstItem = await seedItem({ unit: UNIT });
  const secondItem = await seedItem({ unit: UNIT });
  const firstKey = await receiveAt(firstItem, placeId, '4');
  const secondKey = await receiveAt(secondItem, placeId, '2');
  return { placeId, firstItem, secondItem, firstKey, secondKey };
}

async function receiveMany(placeId: string, keyCount: number): Promise<void> {
  const itemIds: string[] = [];
  for (let made = 0; made < keyCount; made += 1) {
    itemIds.push(await seedItem({ unit: UNIT }));
  }
  const linesMax = 500;
  for (let start = 0; start < itemIds.length; start += linesMax) {
    const chunk = itemIds.slice(start, start + linesMax);
    await runCommand(receiveStockCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-01',
      sourceDocument: null,
      lines: chunk.map((itemId) => ({
        itemId,
        variantId: null,
        quantity: qty('1', UNIT),
        toLocationId: placeId,
      })),
    });
  }
}

async function statementsOfOpen(keyCount: number): Promise<number> {
  const placeId = await seedLocation('storage');
  for (let made = 0; made < keyCount; made += 1) {
    const itemId = await seedItem({ unit: UNIT });
    await receiveAt(itemId, placeId, '1');
  }
  const caller = { ...(await callerOf(clerk(), COUNT_SAVE)), db: counting.db };
  counting.reset();
  await executeCommand(caller, openCommand(), openBody([placeId]));
  return counting.statements();
}

describe('CNT-T03 open a stock count', () => {
  it('CNT-T03 TC1 opens a numbered counting stock count with expected on-hand, business date, freeze instant and one audit row', async () => {
    const arranged = await placeWithTwoKeys();
    const opened = await runOpen(openBody([arranged.placeId]));
    expect(opened.data.number).toBe('CNT-00001');
    expect(opened.data.lineCount).toBe(2);
    const stored = await storedCount(opened.data.stockCountId);
    expect(stored).toMatchObject({
      state: 'counting',
      number: 'CNT-00001',
      openedOn: BUSINESS_DATE,
      blind: false,
    });
    expect(stored?.frozenAt.getTime()).toBe(stored?.createdAt.getTime());
    const lines = await storedLines(opened.data.stockCountId);
    const expectedByKey = new Map(lines.map((line) => [line.stockKeyId, line.expectedBase]));
    expect(expectedByKey.get(arranged.firstKey)).toBe(await balanceOf(arranged.firstKey));
    expect(expectedByKey.get(arranged.secondKey)).toBe(await balanceOf(arranged.secondKey));
    expect(lines.map((line) => line.expectedBase).sort()).toEqual(['2.000000', '4.000000']);
    const places = await storedPlaces(opened.data.stockCountId);
    expect(places).toEqual([
      expect.objectContaining({ locationId: arranged.placeId, named: true, freezing: true }),
    ]);
    const audits = await auditRowsOf(opened.data.stockCountId);
    expect(audits.length).toBeGreaterThan(0);
    expect(new Set(audits.map((row) => row.fieldName))).toEqual(
      new Set(['number', 'state', 'blind', 'place_count', 'line_count', 'write_outcome']),
    );
    const twoKeys = await statementsOfOpen(2);
    await database.reset();
    unitCodeOf.clear();
    await seedStockCountSeries(database);
    const fourKeys = await statementsOfOpen(4);
    expect(fourKeys).toBe(twoKeys);
  });

  it('#370 TC3 refuses a count whose number another count holds, and freezes nothing', async () => {
    const place = await seedLocation('storage');
    const heldPlace = await seedLocation('storage');
    await receiveAt(await seedItem({ unit: UNIT }), place, '5');
    await insertStockCount(database, {
      state: 'posted',
      locationIds: [heldPlace],
      number: 'CNT-00001',
    });

    await expect(runOpen(openBody([place]))).rejects.toMatchObject({
      refusalCode: documentNumberErrors.numberTaken.code,
      fields: [{ field: 'number', message: expect.stringContaining('stock_count CNT-00001') }],
    });

    const frozen = await asUser(database, clerk(), (tx) =>
      tx.select().from(stockCountLocation).where(eq(stockCountLocation.locationId, place)),
    );
    expect(frozen).toEqual([]);
  });

  it('CNT-T03 TC3 opens lines only for the named item', async () => {
    const arranged = await placeWithTwoKeys();
    const opened = await runOpen(openBody([arranged.placeId], { itemIds: [arranged.firstItem] }));
    const lines = await storedLines(opened.data.stockCountId);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.stockKeyId).toBe(arranged.firstKey);
    expect(lines[0]?.expectedBase).toBe('4.000000');
    const items = await storedItems(opened.data.stockCountId);
    expect(items.map((row) => row.itemId)).toEqual([arranged.firstItem]);
  });

  it('CNT-T03 TC4 refuses a place that cannot be counted, an overlapping scope, empty stock, a scope above the limit, an unknown item and a missing series', async () => {
    const receiving = await seedLocation('receiving');
    await expectRefusal(runOpen(openBody([receiving])), stockCountErrors.placeNotCountable.code);

    const otherBranch = await seedLocation('storage', 1);
    await expectRefusal(runOpen(openBody([otherBranch])), stockCountErrors.placeNotCountable.code);

    const inactive = await seedLocation('storage');
    await asUser(database, clerk(), (tx) =>
      tx.update(location).set({ active: false }).where(eq(location.id, inactive)),
    );
    await expectRefusal(runOpen(openBody([inactive])), stockCountErrors.placeNotCountable.code, [
      inactive,
    ]);

    const overlapPlace = await seedLocation('storage');
    const listedItem = await seedItem({ unit: UNIT });
    const otherItem = await seedItem({ unit: UNIT });
    await receiveAt(listedItem, overlapPlace, '2');
    await receiveAt(otherItem, overlapPlace, '3');
    const existing = await insertStockCount(database, {
      locationIds: [overlapPlace],
      number: 'CNT-00999',
      itemIds: [listedItem],
    });
    const overlapCode = await placeCodeOf(database, overlapPlace);
    await expectRefusal(
      runOpen(openBody([overlapPlace], { itemIds: [otherItem] })),
      stockCountErrors.scopeOverlap.code,
      [existing.number, overlapCode],
    );

    const emptyPlace = await seedLocation('storage');
    await expectRefusal(runOpen(openBody([emptyPlace])), stockCountErrors.scopeEmpty.code);

    const largePlace = await seedLocation('storage');
    const largeKeys: string[] = [];
    for (let made = 0; made < 4; made += 1) {
      const itemId = await seedItem({ unit: UNIT });
      largeKeys.push(await receiveAt(itemId, largePlace, '1'));
    }
    await expectRefusal(
      runOpen(openBody([largePlace]), { factoryPorts: countPorts(3) }),
      stockCountErrors.scopeTooLarge.code,
      ['4', '3'],
    );

    const itemPlace = await seedLocation('storage');
    const knownItem = await seedItem({ unit: UNIT });
    await receiveAt(knownItem, itemPlace, '1');
    const unknownItem = uuidv7();
    try {
      await runOpen(openBody([itemPlace], { itemIds: [unknownItem] }));
      expect.fail('expected itemNotFound');
    } catch (error) {
      expect(error).toMatchObject({
        fields: [
          { field: 'itemIds', message: `${itemMasterMessages.itemNotFound} (${unknownItem})` },
        ],
      });
    }

    const otherCompanyPlace = await seedLocation('storage', 1);
    const otherItemId = await seedItem({ unit: UNIT });
    await receiveStockAt(otherItemId, otherCompanyPlace, { ...qty('1', UNIT), onBranch: 1 });
    try {
      await executeCommand(
        await callerOf(clerk(), COUNT_SAVE),
        openStockCountCommand({ branchId: branchId(1), ports }),
        openBody([otherCompanyPlace]),
      );
      expect.fail('expected missing stock_count series');
    } catch (error) {
      expect(JSON.stringify(error)).toContain('stock_count');
    }
  });

  it('CNT-T03 TC5 opens a new count on a place whose earlier count is posted or cancelled', async () => {
    for (const state of ['posted', 'cancelled'] as const) {
      const placeId = await seedLocation('storage');
      const itemId = await seedItem({ unit: UNIT });
      await receiveAt(itemId, placeId, '2');
      await insertStockCount(database, {
        locationIds: [placeId],
        number: `CNT-0088${state === 'posted' ? '1' : '2'}`,
        state,
      });
      const opened = await runOpen(openBody([placeId]));
      expect(opened.data.lineCount).toBe(1);
      expect((await storedCount(opened.data.stockCountId))?.state).toBe('counting');
    }
  });

  it('CNT-T03 TC7 returns the stored result for the same command id and refuses another body', async () => {
    const arranged = await placeWithTwoKeys();
    const body = openBody([arranged.placeId]);
    const first = await runOpen(body);
    const replay = await runOpen(body);
    expect(replay.data).toEqual(first.data);
    await expect(runOpen({ ...body, blind: true })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('CNT-T03 TC8 refuses opening without inventory.stock-count.save or outside the branch', async () => {
    const arranged = await placeWithTwoKeys();
    await expect(
      runOpen(openBody([arranged.placeId]), { granted: new Set() }),
    ).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);
    await expect(
      executeCommand(
        await callerOf(otherBranchUser, COUNT_SAVE),
        openCommand(),
        openBody([arranged.placeId]),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
  });

  it('CNT-T03 TC10 opens 600 lines at the ceiling and refuses 1001 keys against a pack limit of 1000', async () => {
    const widePlace = await seedLocation('storage');
    await receiveMany(widePlace, 600);
    const opened = await runOpen(openBody([widePlace]));
    expect(opened.data.lineCount).toBe(600);
    expect(await storedLines(opened.data.stockCountId)).toHaveLength(600);

    const overPlace = await seedLocation('storage');
    await receiveMany(overPlace, 1001);
    await expectRefusal(
      runOpen(openBody([overPlace]), { factoryPorts: countPorts(1000) }),
      stockCountErrors.scopeTooLarge.code,
      ['1001', '1000'],
    );
  });

  it('CNT-T03 TC11 refuses a scope above the limit before any balance row is locked', async () => {
    const placeId = await seedLocation('storage');
    const keyIds: string[] = [];
    for (let made = 0; made < 4; made += 1) {
      const itemId = await seedItem({ unit: UNIT });
      keyIds.push(await receiveAt(itemId, placeId, '1'));
    }
    const heldKey = keyIds[0] ?? '';
    const held = await holdBalanceForUpdate(database, clerk(), heldKey);
    const posting = postingPoolWithShortLockTimeout(database.appUrl);
    await applyShortLockTimeout(posting.pool);
    try {
      await expectRefusal(
        runOpen(openBody([placeId]), { factoryPorts: countPorts(3), db: posting.db }),
        stockCountErrors.scopeTooLarge.code,
        ['4', '3'],
      );
    } finally {
      await held.release();
      await posting.pool.end();
    }
    expect(await lockBalanceNowait(database, clerk(), heldKey)).toBe(true);
  });
});
