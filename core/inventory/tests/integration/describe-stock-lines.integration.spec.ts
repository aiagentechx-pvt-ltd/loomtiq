import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { describeStockLines, receiveStockCommand } from '../../index';
import { balance, itemVariantCopy } from '../../infra/schema';
import { tenantBranchUser } from './branch-fixture';
import {
  branchId,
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
import { countingReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);
const readPorts = stockReadPorts();

async function receivedKeyId(input: {
  itemId: string;
  placeId: string;
  value: string;
  variantId?: string;
}) {
  const { itemId, placeId, value, variantId } = input;
  if (variantId === undefined) {
    const posted = await receiveStockAt(itemId, placeId, qty(value, 'NAR'));
    return posted.data.lines[0]?.toStockKeyId ?? '';
  }
  const posted = await runCommand(receiveStockCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-01',
    sourceDocument: null,
    lines: [{ itemId, variantId, quantity: qty(value, 'NAR'), toLocationId: placeId }],
  });
  return posted.data.lines[0]?.toStockKeyId ?? '';
}

async function variantOf(itemId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select().from(itemVariantCopy).where(eq(itemVariantCopy.itemId, itemId)),
  );
  if (row === undefined) {
    throw new Error(`Item ${itemId} has no variant.`);
  }
  return row.id;
}

async function setBalance(stockKeyId: string, values: { qtyBase?: string; reservedBase?: string }) {
  await asUser(database, clerk(), (tx) =>
    tx.update(balance).set(values).where(eq(balance.stockKeyId, stockKeyId)),
  );
}

describe('describe stock lines', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('FGD-T03 TC1 describes keys with exact on-hand, reserved and branch, and leaves out an empty key', async () => {
    const placeId = await seedLocation('storage');
    const itemA = await seedItem({ unit: 'NAR' });
    const itemB = await seedItem({ unit: 'NAR' });
    const itemC = await seedItem({ unit: 'NAR' });
    const variantId = await variantOf(itemA);
    const withVariant = await receivedKeyId({ itemId: itemA, placeId, value: '12', variantId });
    const partlyReserved = await receivedKeyId({ itemId: itemB, placeId, value: '10' });
    const empty = await receivedKeyId({ itemId: itemC, placeId, value: '3' });
    await setBalance(partlyReserved, { reservedBase: '4' });
    await setBalance(empty, { qtyBase: '0' });

    const lines = await asUser(database, clerk(), (tx) =>
      describeStockLines(tx, readPorts, [partlyReserved, empty, withVariant]),
    );

    expect(lines.map((line) => line.stockKeyId)).toEqual([partlyReserved, withVariant]);
    expect(lines[1]).toMatchObject({
      variant: { id: variantId },
      onHand: { value: '12', unit: 'NAR' },
      reserved: { value: '0', unit: 'NAR' },
      branchId: branchId(),
    });
    expect(lines[0]).toMatchObject({
      variant: null,
      onHand: { value: '10', unit: 'NAR' },
      reserved: { value: '4', unit: 'NAR' },
      branchId: branchId(),
    });
  });

  it('FGD-T03 TC2 sends the same number of statements for one key and for forty', async () => {
    const placeId = await seedLocation('storage');
    const keyIds: string[] = [];
    for (let index = 0; index < 40; index += 1) {
      const itemId = await seedItem({ unit: 'NAR' });
      keyIds.push(await receivedKeyId({ itemId, placeId, value: String(index + 1) }));
    }
    expect(new Set(keyIds).size).toBe(40);
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsFor = async (ids: string[], expected: number) => {
        const before = counting.statements();
        const { db, auth, resolver } = counting.reader;
        const lines = await withScopedTransaction(db, auth, resolver, (tx) =>
          describeStockLines(tx, readPorts, ids),
        );
        expect(lines).toHaveLength(expected);
        return counting.statements() - before;
      };
      await statementsFor(keyIds.slice(0, 1), 1);
      const one = await statementsFor(keyIds.slice(0, 1), 1);
      const forty = await statementsFor(keyIds, 40);
      expect(forty).toBe(one);
    } finally {
      await counting.end();
    }
  });

  it('FGD-T03 TC3 leaves out another tenant and names the branch of a key in another branch', async () => {
    const placeA = await seedLocation('storage');
    const placeB = await seedLocation('storage', 1);
    const itemId = await seedItem({ unit: 'NAR' });
    const homeKey = await receivedKeyId({ itemId, placeId: placeA, value: '5' });
    const otherBranch = await receiveStockAt(itemId, placeB, { ...qty('6', 'NAR'), onBranch: 1 });
    const otherBranchKey = otherBranch.data.lines[0]?.toStockKeyId ?? '';
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    const seenByHome = await asUser(database, clerk(), (tx) =>
      describeStockLines(tx, readPorts, [homeKey, otherBranchKey]),
    );
    const seenByOther = await asUser(database, tenantBranchUser(otherTenant, 0), (tx) =>
      describeStockLines(tx, readPorts, [homeKey, otherBranchKey]),
    );

    expect(seenByHome.map((line) => [line.stockKeyId, line.branchId])).toEqual([
      [homeKey, branchId(0)],
      [otherBranchKey, branchId(1)],
    ]);
    expect(seenByOther).toEqual([]);
  });
});
