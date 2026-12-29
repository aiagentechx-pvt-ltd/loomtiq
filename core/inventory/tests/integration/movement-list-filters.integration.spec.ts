import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { readMovements, receiveStockCommand, transferCommand } from '../../index';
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
import { stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

function readerOf() {
  return stockReaderOf(database, clerk());
}

async function receiveOn(businessDate: string) {
  const itemId = await seedItem({ unit: 'NAR' });
  const toLocationId = await seedLocation('storage');
  const received = await runCommand(receiveStockCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate,
    sourceDocument: { type: 'goods_receipt', id: uuidv7(), code: 'GR-A1' },
    lines: [
      {
        itemId,
        variantId: null,
        quantity: qty('2', 'NAR'),
        toLocationId,
      },
    ],
  });
  const stockKeyId = received.data.lines[0]?.toStockKeyId;
  if (stockKeyId === undefined) throw new Error('The receipt named no stock key.');
  return { movementId: received.data.movementId, stockKeyId, toLocationId };
}

async function transferOn(businessDate: string) {
  const received = await receiveOn(businessDate);
  const otherPlace = await seedLocation('storage');
  const moved = await runCommand(transferCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate,
    lines: [
      {
        stockKeyId: received.stockKeyId,
        quantity: qty('1', 'NAR'),
        toLocationId: otherPlace,
      },
    ],
  });
  return moved.data.movementId;
}

describe('movement list filters', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1828 TC1 filters by type', async () => {
    await receiveOn('2026-12-02');
    const olderTransfer = await transferOn('2026-12-02');
    await receiveOn('2026-12-03');
    const newerTransfer = await transferOn('2026-12-03');

    const page = await readMovements(readerOf(), { movementType: 'transfer' });

    expect(page.rows.map((row) => row.movementId)).toEqual([newerTransfer, olderTransfer]);
    expect(page.rows.every((row) => row.movementType === 'transfer')).toBe(true);
  });

  it('#1828 TC2 filters by business date', async () => {
    await receiveOn('2026-12-01');
    const middle = await receiveOn('2026-12-02');
    await receiveOn('2026-12-03');

    const page = await readMovements(readerOf(), { from: '2026-12-02', to: '2026-12-02' });

    expect(page.rows.map((row) => row.movementId)).toEqual([middle.movementId]);
    expect(page.rows[0]?.businessDate).toBe('2026-12-02');
  });

  it('#1828 TC3 keeps the filter over pages', async () => {
    await receiveOn('2026-12-02');
    const first = await transferOn('2026-12-02');
    const second = await transferOn('2026-12-03');
    const third = await transferOn('2026-12-04');

    const firstPage = await readMovements(readerOf(), { movementType: 'transfer', pageSize: 2 });
    const secondPage = await readMovements(readerOf(), {
      movementType: 'transfer',
      pageSize: 2,
      pageToken: firstPage.nextPageToken ?? undefined,
    });

    expect(firstPage.rows.map((row) => row.movementId)).toEqual([third, second]);
    expect(firstPage.nextPageToken).not.toBeNull();
    expect(secondPage.rows.map((row) => row.movementId)).toEqual([first]);
    expect(secondPage.rows.every((row) => row.movementType === 'transfer')).toBe(true);
    expect(secondPage.nextPageToken).toBeNull();
  });
});
