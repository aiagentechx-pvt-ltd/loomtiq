import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readShortStock, readUncoveredStock, type MovedStockKey } from '../../index';
import {
  branchId,
  clerk,
  ports,
  qty,
  receiveStockAt,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

describe('stock beyond what requests cover', () => {
  beforeEach(async () => {
    await database.reset();
  });

  /** A key that holds 55 kg once the decision has moved its own part away. */
  async function keyHolding55() {
    const itemId = await seedItem({ unit: 'KGM' });
    const holding = await seedLocation('quality');
    const received = await receiveStockAt(itemId, holding, qty('55', 'KGM'));
    const stockKeyId = received.data.lines[0]?.toStockKeyId;
    if (!stockKeyId) {
      throw new Error('The receipt of 55 KGM returned no stock key.');
    }
    return stockKeyId;
  }

  function uncovered(movedKeys: readonly MovedStockKey[]) {
    return asUser(database, clerk(), (tx) =>
      readUncoveredStock(tx, { branchId: branchId(), ports }, movedKeys),
    );
  }

  function short(movedKeys: readonly MovedStockKey[]) {
    return asUser(database, clerk(), (tx) =>
      readShortStock(tx, { branchId: branchId(), ports }, movedKeys),
    );
  }

  it('#1185 TC1 names a key left with less than others wait for, with both totals before the move', async () => {
    const stockKeyId = await keyHolding55();
    expect(
      await short([{ stockKeyId, moved: [qty('100', 'KGM')], waiting: [qty('60', 'KGM')] }]),
    ).toEqual([{ stockKeyId, held: qty('155', 'KGM'), covered: qty('160', 'KGM') }]);
  });

  it('#1185 TC2 leaves out a key that still holds all others wait for, also when they count in another unit', async () => {
    const stockKeyId = await keyHolding55();
    const moved = [qty('100', 'KGM')];
    expect(await short([{ stockKeyId, moved, waiting: [qty('50', 'KGM')] }])).toEqual([]);
    expect(
      await short([{ stockKeyId, moved, waiting: [qty('50', 'KGM'), qty('5000', 'GRM')] }]),
    ).toEqual([]);
  });

  it('#900 TC1 names a key that still holds more than others wait for, with both totals before the move', async () => {
    const stockKeyId = await keyHolding55();
    expect(
      await uncovered([{ stockKeyId, moved: [qty('100', 'KGM')], waiting: [qty('50', 'KGM')] }]),
    ).toEqual([{ stockKeyId, held: qty('155', 'KGM'), covered: qty('150', 'KGM') }]);
  });

  it('#900 TC2 leaves out a key whose rest others wait for, also when they count in another unit', async () => {
    const stockKeyId = await keyHolding55();
    const moved = [qty('100', 'KGM')];
    expect(await uncovered([{ stockKeyId, moved, waiting: [qty('55', 'KGM')] }])).toEqual([]);
    expect(
      await uncovered([{ stockKeyId, moved, waiting: [qty('50', 'KGM'), qty('5000', 'GRM')] }]),
    ).toEqual([]);
  });

  it('#900 TC2 leaves out a key that never held stock', async () => {
    expect(await uncovered([{ stockKeyId: uuidv7(), moved: [], waiting: [] }])).toEqual([]);
  });
});
