import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { asUser, countingDatabase, useTestDatabase, type CountingDatabase } from '@loomtiq/testing';
import { receiveStockCommand, transferCommand } from '../../index';
import { increaseBalancesTogether } from '../../application/balance-changes';
import type { StockKeyDimensions } from '../../domain/stock-key';
import { balance, stockKey } from '../../infra/schema';
import { internStockKey, internStockKeysInOrder } from '../../infra/stock-key-repository';
import {
  branchId,
  clerk,
  countRows,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { availableOwnKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const UNIT = 'NAR';
const BUSINESS_DATE = '2026-12-05';
const NEW_KEY_COUNT = 50;
const ROUNDS = 10;
const SETTLE_MS = 300;

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
});

interface ReceiptLine {
  itemId: string;
  toLocationId: string;
  quantity: string;
  unit?: string;
}

function receive(lines: ReceiptLine[]) {
  return runCommand(receiveStockCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    sourceDocument: null,
    lines: lines.map(({ itemId, toLocationId, quantity, unit = UNIT }) => ({
      itemId,
      variantId: null,
      quantity: qty(quantity, unit),
      toLocationId,
    })),
  });
}

async function balanceRowOf(stockKeyId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(balance).where(eq(balance.stockKeyId, stockKeyId)),
  );
  return rows[0];
}

describe('inbound posting in batches', () => {
  it('PERF-T07 TC1 a receipt interns and raises balances in three statements', async () => {
    const rackId = await seedLocation('storage');
    const user = clerk();
    const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
    const wanted: StockKeyDimensions[] = [];
    for (let made = 0; made < NEW_KEY_COUNT; made += 1) {
      const itemId = await seedItem({ unit: UNIT });
      wanted.push(availableOwnKey({ branchId: branchId(), itemId, locationId: rackId }));
    }

    const sent = await withScopedTransaction(counting.db, auth, database.resolver, async (tx) => {
      counting.reset();
      const idsByIdentity = await internStockKeysInOrder(tx, writeStamp(user), wanted);
      const interning = counting.statements();
      await increaseBalancesTogether(
        { tx, stamp: writeStamp(user) },
        branchId(),
        [...idsByIdentity.values()].map((stockKeyId) => ({ stockKeyId, qtyBase: '1' })),
      );
      return { interning, balances: counting.statements() - interning };
    });

    expect(sent).toEqual({ interning: 2, balances: 1 });
  });

  it('PERF-T07 TC2 two lines on one new key add up and count as two versions', async () => {
    const rackId = await seedLocation('storage');
    const itemA = await seedItem({ unit: 'KGM' });
    const itemB = await seedItem({ unit: UNIT });
    const itemC = await seedItem({ unit: UNIT });

    const received = await receive([
      { itemId: itemA, toLocationId: rackId, quantity: '10', unit: 'KGM' },
      { itemId: itemB, toLocationId: rackId, quantity: '1' },
      { itemId: itemC, toLocationId: rackId, quantity: '1' },
      { itemId: itemA, toLocationId: rackId, quantity: '2.5', unit: 'KGM' },
    ]);

    const [first, , , fourth] = received.data.lines;
    expect(fourth?.toStockKeyId).toBe(first?.toStockKeyId);
    expect(await balanceRowOf(first?.toStockKeyId ?? '')).toMatchObject({
      qtyBase: '12.500000',
      version: 2,
    });
  });

  it('PERF-T07 TC2 an existing key rises by one version for each line that names it', async () => {
    const rackId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    const first = await receiveStockAt(itemId, rackId, qty('4', UNIT));
    const keyId = first.data.lines[0]?.toStockKeyId ?? '';

    await receive([
      { itemId, toLocationId: rackId, quantity: '1' },
      { itemId, toLocationId: rackId, quantity: '2' },
      { itemId, toLocationId: rackId, quantity: '3' },
    ]);

    expect(await balanceRowOf(keyId)).toMatchObject({ qtyBase: '10.000000', version: 4 });
  });

  it('PERF-T07 TC3 a key that already exists is reused and never duplicated', async () => {
    const rackId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    const first = await receiveStockAt(itemId, rackId, qty('1', UNIT));
    const keysBefore = await countRows(stockKey);

    const second = await receiveStockAt(itemId, rackId, qty('1', UNIT));

    expect(second.data.lines[0]?.toStockKeyId).toBe(first.data.lines[0]?.toStockKeyId);
    expect(await countRows(stockKey)).toBe(keysBefore);
  });

  it('PERF-T07 TC3 a key another transaction inserted first and committed is the key used', async () => {
    const rackId = await seedLocation('storage');
    const itemId = await seedItem({ unit: UNIT });
    const dimensions = availableOwnKey({ branchId: branchId(), itemId, locationId: rackId });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let inserted: () => void = () => undefined;
    const insertedKey = new Promise<void>((resolve) => {
      inserted = resolve;
    });
    const firstWriter = asUser(database, clerk(), async (tx) => {
      const key = await internStockKey(tx, writeStamp(clerk()), dimensions);
      inserted();
      await held;
      return key.id;
    });
    await insertedKey;

    const receipt = receiveStockAt(itemId, rackId, qty('3', UNIT));
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    release();
    const [firstWriterKeyId, received] = await Promise.all([firstWriter, receipt]);

    expect(received.data.lines[0]?.toStockKeyId).toBe(firstWriterKeyId);
    expect(await balanceRowOf(firstWriterKeyId)).toMatchObject({
      qtyBase: '3.000000',
      version: 1,
    });
  });

  it('PERF-T07 TC4 two receipts in opposite line order and a transfer between their keys all finish', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const itemId = await seedItem({ unit: UNIT });
      const rackOne = await seedLocation('storage');
      const rackTwo = await seedLocation('storage');
      const stocked = await receive([
        { itemId, toLocationId: rackOne, quantity: '100' },
        { itemId, toLocationId: rackTwo, quantity: '1' },
      ]);
      const [rackOneKeyId = '', rackTwoKeyId = ''] = stocked.data.lines.map(
        (line) => line.toStockKeyId,
      );
      const lineOne = { itemId, toLocationId: rackOne, quantity: '5' };
      const lineTwo = { itemId, toLocationId: rackTwo, quantity: '5' };

      const outcomes = await Promise.allSettled([
        receive([lineOne, lineTwo]),
        receive([lineTwo, lineOne]),
        runCommand(transferCommand({ branchId: branchId(), ports }), {
          commandId: uuidv7(),
          businessDate: BUSINESS_DATE,
          lines: [{ stockKeyId: rackOneKeyId, quantity: qty('1', UNIT), toLocationId: rackTwo }],
        }),
      ]);

      expect(outcomes.map((outcome) => outcome.status)).toEqual([
        'fulfilled',
        'fulfilled',
        'fulfilled',
      ]);
      expect(await balanceRowOf(rackOneKeyId)).toMatchObject({ qtyBase: '109.000000', version: 4 });
      expect(await balanceRowOf(rackTwoKeyId)).toMatchObject({ qtyBase: '12.000000', version: 4 });
    }
  });

  it('PERF-T07 TC lock order two inbound postings over the same keys in opposite order both commit', async () => {
    const racks = [
      await seedLocation('storage'),
      await seedLocation('storage'),
      await seedLocation('storage'),
    ];
    for (let round = 0; round < ROUNDS; round += 1) {
      const itemId = await seedItem({ unit: UNIT });
      const lines = racks.map((toLocationId) => ({ itemId, toLocationId, quantity: '1' }));
      const stocked = await receive(lines);

      const outcomes = await Promise.allSettled([receive(lines), receive([...lines].reverse())]);

      expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
      for (const line of stocked.data.lines) {
        expect(await balanceRowOf(line.toStockKeyId)).toMatchObject({
          qtyBase: '3.000000',
          version: 3,
        });
      }
    }
  });
});
