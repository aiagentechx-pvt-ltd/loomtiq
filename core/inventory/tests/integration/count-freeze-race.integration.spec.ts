import { eq } from 'drizzle-orm';
import { stockCountErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { openStockCountCommand, transferCommand } from '../../index';
import { InventoryRefusal } from '../../application/line-support';
import { stockCountLine } from '../../infra/stock-count-schema';
import {
  applyShortLockTimeout,
  holdChangedBalance,
  holdNewKeyAtPlace,
  holdStockCountSeries,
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
import { seedStockCountSeries } from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const BUSINESS_DATE = '2026-12-14';
const COUNT_SAVE = new Set(['inventory.stock-count.save']);
const WAIT_MS = 250;
const TRANSFER_COUNT = 10;

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedStockCountSeries(database);
});

async function receiveAt(itemId: string, locationId: string, value: string) {
  const received = await receiveStockAt(itemId, locationId, qty(value, UNIT));
  return received.data.lines[0]?.toStockKeyId ?? '';
}

function openBody(locationIds: readonly string[]) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    locationIds: [...locationIds],
    itemIds: [],
    blind: false,
  };
}

async function openOn(locationIds: readonly string[]) {
  return executeCommand(
    await callerOf(clerk(), COUNT_SAVE),
    openStockCountCommand({ branchId: branchId(), ports }),
    openBody(locationIds),
  );
}

function transferOut(fromKeyId: string, toLocationId: string) {
  return runCommand(transferCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId }],
  });
}

async function storedLines(stockCountId: string) {
  return asUser(database, clerk(), (tx) =>
    tx.select().from(stockCountLine).where(eq(stockCountLine.stockCountId, stockCountId)),
  );
}

async function stillPending(attempt: Promise<unknown>, waitMs: number): Promise<boolean> {
  const pending = Symbol('pending');
  const outcome = await Promise.race([
    attempt.then(
      () => 'done',
      () => 'done',
    ),
    new Promise<typeof pending>((resolve) => {
      setTimeout(() => resolve(pending), waitMs);
    }),
  ]);
  return outcome === pending;
}

async function expectFrozen(attempt: Promise<unknown>): Promise<void> {
  try {
    await attempt;
    expect.fail('expected stock_frozen_by_count');
  } catch (error) {
    if (!(error instanceof InventoryRefusal)) {
      throw error;
    }
    expect(error.refusalCode).toBe(stockCountErrors.stockFrozen.code);
  }
}

describe('CNT-T03 count freeze races', () => {
  it('CNT-T03 TC6 waits for a transfer that changed a balance, then snapshots the committed quantity', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    const fromKeyId = await receiveAt(itemId, placeId, '4');
    const held = await holdChangedBalance(database, clerk(), {
      stockKeyId: fromKeyId,
      qtyBase: '3.000000',
    });
    const opening = openOn([placeId]);
    try {
      expect(await stillPending(opening, WAIT_MS)).toBe(true);
    } finally {
      await held.release();
    }
    const opened = await opening;
    const lines = await storedLines(opened.data.stockCountId);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.expectedBase).toBe('3.000000');
    expect(await balanceOf(fromKeyId)).toBe('3.000000');
  });

  it('CNT-T03 TC6 waits for a transfer that creates a new stock key, then snapshots that key', async () => {
    const existingItem = await seedItem({ unit: UNIT });
    const newItem = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    await receiveAt(existingItem, placeId, '2');
    const held = await holdNewKeyAtPlace(database, clerk(), {
      branchId: branchId(),
      itemId: newItem,
      locationId: placeId,
      qtyBase: '5.000000',
    });
    const opening = openOn([placeId]);
    try {
      expect(await stillPending(opening, WAIT_MS)).toBe(true);
    } finally {
      await held.release();
    }
    const opened = await opening;
    const lines = await storedLines(opened.data.stockCountId);
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.expectedBase).sort()).toEqual(['2.000000', '5.000000']);
  });

  it('CNT-T03 TC6 makes a transfer wait while an opening holds places and balances, then refuses it', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    const otherId = await seedLocation('storage');
    const fromKeyId = await receiveAt(itemId, placeId, '4');
    const held = await holdStockCountSeries(database, clerk());
    const opening = openOn([placeId]);
    expect(await stillPending(opening, WAIT_MS)).toBe(true);
    const transfer = transferOut(fromKeyId, otherId);
    try {
      expect(await stillPending(transfer, WAIT_MS)).toBe(true);
    } finally {
      await held.release();
    }
    const opened = await opening;
    expect(opened.data.lineCount).toBe(1);
    await expectFrozen(transfer);
  });

  it('CNT-T03 TC6 makes a transfer that creates a new key wait on the place row, then refuses it', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const sourceId = await seedLocation('storage');
    const placeId = await seedLocation('storage');
    const fromKeyId = await receiveAt(itemId, sourceId, '4');
    const existingItem = await seedItem({ unit: UNIT });
    await receiveAt(existingItem, placeId, '2');
    const held = await holdStockCountSeries(database, clerk());
    const opening = openOn([placeId]);
    expect(await stillPending(opening, WAIT_MS)).toBe(true);
    const transfer = transferOut(fromKeyId, placeId);
    try {
      expect(await stillPending(transfer, WAIT_MS)).toBe(true);
    } finally {
      await held.release();
    }
    await opening;
    await expectFrozen(transfer);
  });

  it('CNT-T03 TC6 lets one of two overlapping openings succeed and refuses the other with count_scope_overlap', async () => {
    const itemId = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    await receiveAt(itemId, placeId, '4');
    const outcomes = await Promise.allSettled([openOn([placeId]), openOn([placeId])]);
    const opened = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(opened).toHaveLength(1);
    expect(refused).toHaveLength(1);
    const failure = refused[0];
    if (failure?.status !== 'rejected') {
      throw new Error('the second opening should be refused');
    }
    expect(failure.reason).toMatchObject({ refusalCode: stockCountErrors.scopeOverlap.code });
  });

  it('CNT-T03 TC6 finishes ten transfers and an opening on the same place without a deadlock', async () => {
    const placeId = await seedLocation('storage');
    const otherId = await seedLocation('storage');
    const keyIds: string[] = [];
    for (let made = 0; made < TRANSFER_COUNT; made += 1) {
      const itemId = await seedItem({ unit: UNIT });
      keyIds.push(await receiveAt(itemId, placeId, '4'));
    }
    const outcomes = await Promise.allSettled([
      openOn([placeId]),
      ...keyIds.map((fromKeyId) => transferOut(fromKeyId, otherId)),
    ]);
    for (const outcome of outcomes) {
      if (outcome.status === 'fulfilled') {
        continue;
      }
      expect(outcome.reason).toMatchObject({ refusalCode: stockCountErrors.stockFrozen.code });
    }
    expect(outcomes[0]?.status).toBe('fulfilled');
  });

  it('CNT-T03 TC11 posts a transfer at another place while an opening holds its locks', async () => {
    const countedItem = await seedItem({ unit: UNIT });
    const otherItem = await seedItem({ unit: UNIT });
    const placeId = await seedLocation('storage');
    const fromPlace = await seedLocation('storage');
    const toPlace = await seedLocation('storage');
    await receiveAt(countedItem, placeId, '4');
    const fromKeyId = await receiveAt(otherItem, fromPlace, '4');
    const held = await holdStockCountSeries(database, clerk());
    const opening = openOn([placeId]);
    expect(await stillPending(opening, WAIT_MS)).toBe(true);
    const posting = postingPoolWithShortLockTimeout(database.appUrl);
    await applyShortLockTimeout(posting.pool);
    try {
      const posted = await executeCommand(
        { ...(await callerOf(clerk())), db: posting.db },
        transferCommand({ branchId: branchId(), ports }),
        {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          lines: [{ stockKeyId: fromKeyId, quantity: qty('1', UNIT), toLocationId: toPlace }],
        },
      );
      expect(posted.data.movementId).toBeTruthy();
    } finally {
      await held.release();
      await posting.pool.end();
    }
    await opening;
  });
});
