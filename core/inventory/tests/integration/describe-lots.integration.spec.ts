import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { describeLots } from '../../index';
import { appendAttributeValues } from '../../infra/attribute-value-repository';
import { findOrCreateLots } from '../../infra/lot-repository';
import { clerk, seedItem, useFixtureDatabase } from './inventory-fixtures';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

async function storeLot(code: string, manufactureDate: string | null): Promise<string> {
  const itemId = await seedItem({ unit: 'NAR' });
  const stored = await asUser(database, clerk(), (tx) =>
    findOrCreateLots(tx, writeStamp(clerk()), [
      {
        itemId,
        code,
        originPartyId: null,
        originLotCode: null,
        manufactureDate,
        expiryDate: null,
        expirySource: null,
        retestDate: null,
      },
    ]),
  );
  const lot = stored.get(itemId)?.get(code);
  if (!lot) {
    throw new Error(`Lot ${code} was not stored.`);
  }
  return lot.id;
}

function measure(lotId: string, valueDecimal: string) {
  return asUser(database, clerk(), (tx) =>
    appendAttributeValues(tx, writeStamp(clerk()), [
      {
        lotId,
        handlingUnitId: null,
        attributeCode: 'attr_a',
        valueType: 'decimal',
        valueText: null,
        valueDecimal,
        valueUnit: 'KGM',
        valueDate: null,
        valueBool: null,
        source: 'measured',
        reasonCode: null,
      },
    ]),
  );
}

const describedTo = (user: SeededUser, lotIds: readonly string[]) =>
  asUser(database, user, (tx) => describeLots(tx, lotIds));

describe('describe lots', () => {
  it('#1868 TC6 gives the manufacture date and the newest value of each lot, and leaves an unknown lot out', async () => {
    const measuredLotId = await storeLot('LOT-A', '2026-12-01');
    const plainLotId = await storeLot('LOT-B', null);
    await measure(measuredLotId, '1.2');
    await measure(measuredLotId, '1.25');

    expect(await describedTo(clerk(), [measuredLotId, plainLotId, uuidv7()])).toEqual(
      new Map([
        [
          measuredLotId,
          {
            code: 'LOT-A',
            manufactureDate: '2026-12-01',
            attributes: [{ code: 'attr_a', value: '1.25', unit: 'KGM', source: 'measured' }],
          },
        ],
        [plainLotId, { code: 'LOT-B', manufactureDate: null, attributes: [] }],
      ]),
    );
  });

  it("#1868 TC7 leaves out another tenant's lot", async () => {
    const lotId = await storeLot('LOT-C', null);
    const [, otherTenant] = database.fixture.tenants;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await describedTo(otherTenant.users.corporate, [lotId])).toEqual(new Map());
  });
});
