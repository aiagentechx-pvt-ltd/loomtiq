import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { readStock } from '../../application/read-stock';
import { receiveStockCommand, setTrackingDimensionsCommand } from '../../index';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { readIndexDefinition } from './stock-count-index.sql-escape';
import { stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const GRANTED = new Set(['inventory.receipt.save', 'inventory.tracking-policy.save']);
const BUSINESS_DATE = '2026-12-21';

async function lotTrackedItem(): Promise<string> {
  const itemId = await seedItem({ unit: 'NAR' });
  await runCommand(
    setTrackingDimensionsCommand,
    {
      commandId: uuidv7(),
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
    },
    GRANTED,
  );
  return itemId;
}

async function receiveLot(itemId: string, locationId: string, lotCode: string) {
  await runCommand(
    receiveStockCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: { value: '4', unit: 'NAR' },
          toLocationId: locationId,
          lot: { code: lotCode },
        },
      ],
    },
    GRANTED,
  );
}

describe('stock of one lot', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1832 TC1 lists the stock of a lot', async () => {
    const itemId = await lotTrackedItem();
    const firstPlace = await seedLocation('storage');
    const secondPlace = await seedLocation('storage');
    await receiveLot(itemId, firstPlace, 'L-2291');
    await receiveLot(itemId, secondPlace, 'L-2291');
    await receiveLot(itemId, firstPlace, 'L-2276');
    const all = await readStock(stockReaderOf(database, clerk()), stockReadPorts(), {
      pageSize: 50,
    });
    const lotId = all.rows.find((row) => row.lot?.code === 'L-2291')?.lot?.id;
    if (lotId === undefined) {
      throw new Error('Lot L-2291 was not on the stock list.');
    }

    const page = await readStock(stockReaderOf(database, clerk()), stockReadPorts(), {
      pageSize: 50,
      lotId,
    });

    expect(page.rows).toHaveLength(2);
    expect(page.rows.every((row) => row.lot?.id === lotId)).toBe(true);
    expect(new Set(page.rows.map((row) => row.location.id))).toEqual(
      new Set([firstPlace, secondPlace]),
    );
  });

  it('#1832 TC2 keeps to the tenant', async () => {
    const itemId = await lotTrackedItem();
    const place = await seedLocation('storage');
    await receiveLot(itemId, place, 'L-2291');
    const home = await readStock(stockReaderOf(database, clerk()), stockReadPorts(), {
      pageSize: 50,
    });
    const lotId = home.rows[0]?.lot?.id;
    if (lotId === undefined) {
      throw new Error('The home lot was not on the stock list.');
    }
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('The fixture needs a second tenant.');
    }

    const page = await readStock(
      stockReaderOf(database, otherTenant.users.corporate),
      stockReadPorts(),
      { pageSize: 50, lotId },
    );

    expect(page.rows).toEqual([]);
  });

  it('#2353 TC1 finds the stock of a lot through an index of the tenant and the lot', async () => {
    const definition = await readIndexDefinition(database.adminUrl, 'stock_key_tenant_lot_idx');

    expect(definition).toContain('(tenant_id, lot_id)');
  });
});
