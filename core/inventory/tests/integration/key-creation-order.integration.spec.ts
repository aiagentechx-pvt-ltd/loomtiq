import { count } from 'drizzle-orm';
import type { PlaceResult, ReceiveResult } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  openingBalanceCommand,
  receiveStockCommand,
  transferCommand,
} from '../../index';
import { stockKey } from '../../infra/schema';
import { internStockKey, internStockKeysInOrder } from '../../infra/stock-key-repository';
import {
  branchId,
  clerk,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { availableOwnKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const ROUNDS = 12;
const BUSINESS_DATE = '2026-12-03';

function receiptLine(itemId: string, toLocationId: string) {
  return { itemId, variantId: null, quantity: qty('1', 'NAR'), toLocationId };
}

function receiptBody(lines: ReturnType<typeof receiptLine>[]) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    sourceDocument: null,
    lines,
  };
}

function openingLine(itemId: string, toLocationId: string) {
  return {
    itemId,
    variantId: null,
    quantity: qty('1', 'NAR'),
    toLocationId,
    status: 'available' as const,
  };
}

function openingBody(lines: ReturnType<typeof openingLine>[]) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines,
  };
}

function transferBody(
  lines: { stockKeyId: string; quantity: { value: string; unit: string }; toLocationId: string }[],
) {
  return {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    lines,
  };
}

async function receive(body: unknown) {
  return runCommand(receiveStockCommand({ branchId: branchId(), ports }), body);
}

async function openBalance(body: unknown) {
  return runCommand(openingBalanceCommand({ branchId: branchId(), ports }), body);
}

async function transfer(body: unknown) {
  return runCommand(transferCommand({ branchId: branchId(), ports }), body);
}

/** Returns a settled command's result, or throws that rejection's own reason. */
function postedOf<
  TCommand extends
    | Awaited<ReturnType<typeof receive>>
    | Awaited<ReturnType<typeof transfer>>
    | Awaited<ReturnType<typeof openBalance>>,
>(outcome: PromiseSettledResult<TCommand> | undefined): TCommand['data'] {
  if (outcome === undefined) {
    throw new Error('Expected a settled command outcome.');
  }
  if (outcome.status === 'rejected') {
    throw outcome.reason;
  }
  return outcome.value.data;
}

function toKeyByItem(result: ReceiveResult) {
  return new Map(result.lines.map((line) => [line.itemId, line.toStockKeyId]));
}

function destinationByFrom(result: PlaceResult) {
  return new Map(result.lines.map((line) => [line.fromStockKeyId, line.toStockKeyId]));
}

function requireKeyId(label: string, value: string | undefined): string {
  if (value === undefined) {
    throw new Error(`Missing stock key id for ${label}.`);
  }
  return value;
}

describe('key creation order', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-T36 TC1 two concurrent receipts with opposite line order both post', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const firstItemId = await seedItem({ unit: 'NAR' });
      const secondItemId = await seedItem({ unit: 'NAR' });
      const bin = await seedLocation('receiving');
      const settled = await Promise.allSettled([
        receive(
          receiptBody([receiptLine(firstItemId, bin), receiptLine(secondItemId, bin)]),
        ),
        receive(
          receiptBody([receiptLine(secondItemId, bin), receiptLine(firstItemId, bin)]),
        ),
      ]);
      const first = postedOf(settled[0]);
      const second = postedOf(settled[1]);
      expect(first.lines.map((line) => line.itemId)).toEqual([firstItemId, secondItemId]);
      expect(second.lines.map((line) => line.itemId)).toEqual([secondItemId, firstItemId]);
      const firstKeys = toKeyByItem(first);
      const secondKeys = toKeyByItem(second);
      expect(firstKeys.get(firstItemId)).toBe(secondKeys.get(firstItemId));
      expect(firstKeys.get(secondItemId)).toBe(secondKeys.get(secondItemId));
    }
  });

  it('INV-T36 TC2 two concurrent transfers with opposite line order both post', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const firstItemId = await seedItem({ unit: 'NAR' });
      const secondItemId = await seedItem({ unit: 'NAR' });
      const firstPlace = await seedLocation('storage');
      const secondPlace = await seedLocation('storage');
      const thirdPlace = await seedLocation('storage');
      const firstAtFirst = requireKeyId(
        'first item at first place',
        (await receive(receiptBody([receiptLine(firstItemId, firstPlace)]))).data.lines[0]
          ?.toStockKeyId,
      );
      const firstAtSecond = requireKeyId(
        'first item at second place',
        (await receive(receiptBody([receiptLine(firstItemId, secondPlace)]))).data.lines[0]
          ?.toStockKeyId,
      );
      const secondAtFirst = requireKeyId(
        'second item at first place',
        (await receive(receiptBody([receiptLine(secondItemId, firstPlace)]))).data.lines[0]
          ?.toStockKeyId,
      );
      const secondAtSecond = requireKeyId(
        'second item at second place',
        (await receive(receiptBody([receiptLine(secondItemId, secondPlace)]))).data.lines[0]
          ?.toStockKeyId,
      );
      const settled = await Promise.allSettled([
        transfer(
          transferBody([
            { stockKeyId: firstAtFirst, quantity: qty('1', 'NAR'), toLocationId: thirdPlace },
            { stockKeyId: secondAtFirst, quantity: qty('1', 'NAR'), toLocationId: thirdPlace },
          ]),
        ),
        transfer(
          transferBody([
            { stockKeyId: secondAtSecond, quantity: qty('1', 'NAR'), toLocationId: thirdPlace },
            { stockKeyId: firstAtSecond, quantity: qty('1', 'NAR'), toLocationId: thirdPlace },
          ]),
        ),
      ]);
      const first = postedOf(settled[0]);
      const second = postedOf(settled[1]);
      expect(first.lines.map((line) => line.fromStockKeyId)).toEqual([
        firstAtFirst,
        secondAtFirst,
      ]);
      expect(second.lines.map((line) => line.fromStockKeyId)).toEqual([
        secondAtSecond,
        firstAtSecond,
      ]);
      const firstDest = destinationByFrom(first);
      const secondDest = destinationByFrom(second);
      expect(firstDest.get(firstAtFirst)).toBe(secondDest.get(firstAtSecond));
      expect(firstDest.get(secondAtFirst)).toBe(secondDest.get(secondAtSecond));
    }
  });

  it('INV-T36 TC3 concurrent receipt and opening with opposite line order both post', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const firstItemId = await seedItem({ unit: 'NAR' });
      const secondItemId = await seedItem({ unit: 'NAR' });
      const bin = await seedLocation('storage');
      const [receiptOutcome, openingOutcome] = await Promise.allSettled([
        receive(
          receiptBody([receiptLine(firstItemId, bin), receiptLine(secondItemId, bin)]),
        ),
        openBalance(
          openingBody([openingLine(secondItemId, bin), openingLine(firstItemId, bin)]),
        ),
      ]);
      const received = postedOf(receiptOutcome);
      const opened = postedOf(openingOutcome);
      const receiptKeys = toKeyByItem(received);
      const openingKeys = toKeyByItem(opened);
      expect(receiptKeys.get(firstItemId)).toBe(openingKeys.get(firstItemId));
      expect(receiptKeys.get(secondItemId)).toBe(openingKeys.get(secondItemId));
    }
  });

  it('INV-T36 TC5 internStockKeysInOrder dedupes and reuses existing keys', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const dimensions = availableOwnKey({
      branchId: branchId(),
      itemId,
      locationId: bin,
    });
    const stamp = writeStamp(clerk());
    const first = await asUser(database, clerk(), (tx) =>
      internStockKeysInOrder(tx, stamp, [dimensions, dimensions]),
    );
    expect(first.size).toBe(1);
    const onlyId = [...first.values()][0];
    if (onlyId === undefined) {
      throw new Error('Expected one interned stock key id.');
    }
    const beforeCount = await asUser(database, clerk(), async (tx) => {
      const [row] = await tx.select({ total: count() }).from(stockKey);
      return row?.total ?? 0;
    });
    const second = await asUser(database, clerk(), (tx) =>
      internStockKeysInOrder(tx, stamp, [dimensions]),
    );
    expect([...second.values()]).toEqual([onlyId]);
    const afterCount = await asUser(database, clerk(), async (tx) => {
      const [row] = await tx.select({ total: count() }).from(stockKey);
      return row?.total ?? 0;
    });
    expect(afterCount).toBe(beforeCount);
    const seeded = await asUser(database, clerk(), (tx) => internStockKey(tx, stamp, dimensions));
    expect(seeded.created).toBe(false);
    expect(seeded.id).toBe(onlyId);
  });
});
