import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readStockKeyTracking, setTrackingDimensionsCommand } from '../../index';
import { lot } from '../../infra/schema';
import { nar, receiveAt, unitItem, unitReads } from './handling-unit-fixtures';
import {
  clerk,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

describe('stock key tracking', () => {
  beforeEach(async () => {
    await database.reset();
  });

  /** Receives ten pieces with the given lot or unit; returns the new key. */
  async function receiveTracked(itemId: string, tracked: Record<string, unknown>) {
    const toLocationId = await seedLocation('storage');
    const received = await receiveAt(0, [
      { itemId, variantId: null, quantity: nar('10'), toLocationId, ...tracked },
    ]);
    return received.data.lines[0]?.toStockKeyId ?? '';
  }

  async function lotIdOf(code: string) {
    const [row] = await asUser(database, clerk(), (tx) =>
      tx.select({ id: lot.id }).from(lot).where(eq(lot.code, code)),
    );
    return row?.id;
  }

  async function lotItem() {
    const itemId = await seedItem({ unit: 'NAR' });
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
    });
    return itemId;
  }

  async function plainKey() {
    const received = await receiveStockAt(
      await seedItem({ unit: 'KGM' }),
      await seedLocation('storage'),
      qty('5', 'KGM'),
    );
    return received.data.lines[0]?.toStockKeyId ?? '';
  }

  it('#1421 TC1 gives the lot, the handling unit with its type, or null for each known key', async () => {
    const lotKeyId = await receiveTracked(await lotItem(), { lot: { code: 'LOT-1' } });
    const unitKeyId = await receiveTracked(await unitItem(), {
      handlingUnit: { code: 'BOX-1', typeKey: 'type_box' },
    });
    const plainKeyId = await plainKey();
    const box = await storedUnit('BOX-1');
    const unknownKeyId = uuidv7();

    const tracking = await asUser(database, clerk(), (tx) =>
      readStockKeyTracking(tx, [lotKeyId, unitKeyId, plainKeyId, unknownKeyId]),
    );

    expect(Object.fromEntries(tracking)).toEqual({
      [lotKeyId]: {
        lotId: await lotIdOf('LOT-1'),
        handlingUnitId: null,
        handlingUnitTypeKey: null,
      },
      [unitKeyId]: {
        lotId: null,
        handlingUnitId: box.id,
        handlingUnitTypeKey: 'type_box',
      },
      [plainKeyId]: { lotId: null, handlingUnitId: null, handlingUnitTypeKey: null },
    });
  });

  it('#1421 TC2 reads 200 keys in one statement', async () => {
    const stockKeyId = await plainKey();
    const otherKeyIds = Array.from({ length: 199 }, () => uuidv7());

    await asUser(database, clerk(), async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      const tracking = await readStockKeyTracking(tx, [...otherKeyIds, stockKeyId]);

      expect(selectSpy).toHaveBeenCalledTimes(1);
      selectSpy.mockRestore();
      expect([...tracking.keys()]).toEqual([stockKeyId]);
    });
  });

  it('#1421 TC3 leaves out a key of another tenant', async () => {
    const stockKeyId = await plainKey();
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    const tracking = await asUser(database, otherTenant.users.corporate, (tx) =>
      readStockKeyTracking(tx, [stockKeyId]),
    );

    expect(tracking.size).toBe(0);
  });
});
