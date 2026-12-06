import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readStock, setInspectionRequiredCommand } from '../../index';
import {
  callerOf,
  clerk,
  receiveStockAt,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { stockReadPorts, stockReaderOf } from './stock-read-fixture';

const readPorts = stockReadPorts();
const database = useTestDatabase();
useFixtureDatabase(database);

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function receive(locationId: string, options: { held?: boolean } = {}) {
  const itemId = await seedItem({ unit: 'NAR' });
  if (options.held === true) {
    await executeCommand(await callerOf(clerk()), setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired: true,
    });
  }
  const posted = await receiveStockAt(itemId, locationId, { value: '3', unit: 'NAR' });
  return posted.data.lines[0]?.toStockKeyId ?? '';
}

describe('stock read by location type', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  async function stockAtThreeLocationTypes() {
    const receiving = await seedLocation('receiving');
    const quality = await seedLocation('quality');
    const storage = await seedLocation('storage');
    const receivingKey = await receive(receiving);
    const storageKey = await receive(storage);
    const qualityKeys = [await receive(quality), await receive(quality)].sort();
    const heldKey = await receive(quality, { held: true });
    return { receivingKey, storageKey, qualityKeys, heldKey };
  }

  it('#78 TC1 returns only the lines in locations of the asked type', async () => {
    const seeded = await stockAtThreeLocationTypes();
    const page = await readStock(readerOf(), readPorts, { locationType: 'quality', pageSize: 50 });
    expect(page.rows.map((row) => row.stockKeyId).sort()).toEqual(
      [...seeded.qualityKeys, seeded.heldKey].sort(),
    );
    expect(page.rows.every((row) => row.location.type === 'quality')).toBe(true);
  });

  it('#78 TC2 combines with status and pages without repeats or gaps', async () => {
    const seeded = await stockAtThreeLocationTypes();
    const matched: string[] = [];
    let token: string | undefined;
    do {
      const page = await readStock(readerOf(), readPorts, {
        locationType: 'quality',
        status: 'available',
        pageSize: 1,
        pageToken: token,
      });
      expect(page.rows.length).toBeLessThanOrEqual(1);
      matched.push(...page.rows.map((row) => row.stockKeyId));
      token = page.nextPageToken ?? undefined;
    } while (token !== undefined);
    expect(matched).toEqual(seeded.qualityKeys);
  });

  it('#78 TC3 shows another tenant none of the lines', async () => {
    await stockAtThreeLocationTypes();
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const page = await readStock(readerOf(otherTenant.users.corporate), readPorts, {
      locationType: 'quality',
      pageSize: 50,
    });
    expect(page.rows).toHaveLength(0);
  });
});
