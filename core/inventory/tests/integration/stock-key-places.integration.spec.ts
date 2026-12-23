import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readStockKeyPlaces } from '../../index';
import {
  clerk,
  qty,
  receiveStockAt,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

describe('stock key places', () => {
  beforeEach(async () => {
    await database.reset();
  });

  async function twoKeys() {
    const itemId = await seedItem({ unit: 'KGM' });
    const rackA = await seedLocation('storage');
    const holding = await seedLocation('quality');
    const first = await receiveStockAt(itemId, rackA, qty('5', 'KGM'));
    const second = await receiveStockAt(itemId, holding, qty('3', 'KGM'));
    return {
      rackA,
      holding,
      firstKeyId: first.data.lines[0]?.toStockKeyId ?? '',
      secondKeyId: second.data.lines[0]?.toStockKeyId ?? '',
    };
  }

  it('INS-T01 TC5 maps known keys to their places, leaves out an unknown key, and reads in one statement', async () => {
    const { rackA, holding, firstKeyId, secondKeyId } = await twoKeys();
    const unknownKeyId = uuidv7();

    await asUser(database, clerk(), async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      const places = await readStockKeyPlaces(tx, [firstKeyId, secondKeyId, unknownKeyId]);

      expect(selectSpy).toHaveBeenCalledTimes(1);
      selectSpy.mockRestore();
      expect(places.size).toBe(2);
      expect(places.get(firstKeyId)).toMatchObject({ locationId: rackA, locationType: 'storage' });
      expect(places.get(secondKeyId)).toMatchObject({
        locationId: holding,
        locationType: 'quality',
      });
      expect(places.get(firstKeyId)?.code).toMatch(/^storage-/);
      expect(places.get(firstKeyId)?.name).toBe('storage');
      expect(places.has(unknownKeyId)).toBe(false);
    });
  });

  it('#899 TC1 finds every known key among 70,000 ids', async () => {
    const { rackA, holding, firstKeyId, secondKeyId } = await twoKeys();
    const unknownKeyIds = Array.from({ length: 69_998 }, () => uuidv7());

    const places = await asUser(database, clerk(), (tx) =>
      readStockKeyPlaces(tx, [firstKeyId, ...unknownKeyIds, secondKeyId]),
    );

    expect([...places].map(([stockKeyId, place]) => [stockKeyId, place.locationId])).toEqual([
      [firstKeyId, rackA],
      [secondKeyId, holding],
    ]);
  });

  it.each([
    [10_000, 1],
    [10_001, 2],
  ])('#899 TC2 reads %i ids in %i statement(s)', async (idCount, statementCount) => {
    const stockKeyIds = Array.from({ length: idCount }, () => uuidv7());

    await asUser(database, clerk(), async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      await readStockKeyPlaces(tx, stockKeyIds);

      expect(selectSpy).toHaveBeenCalledTimes(statementCount);
      selectSpy.mockRestore();
    });
  });

  it('INS-T01 TC5 sends no statement for an empty list', async () => {
    await asUser(database, clerk(), async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      const places = await readStockKeyPlaces(tx, []);

      expect(places.size).toBe(0);
      expect(selectSpy).not.toHaveBeenCalled();
      selectSpy.mockRestore();
    });
  });

  it('INS-T01 TC5 leaves out a key of another tenant', async () => {
    const { firstKeyId } = await twoKeys();
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    const places = await asUser(database, otherTenant.users.corporate, (tx) =>
      readStockKeyPlaces(tx, [firstKeyId]),
    );

    expect(places.size).toBe(0);
  });
});
