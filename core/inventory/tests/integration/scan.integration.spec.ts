import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { applyItemChange } from '../../index';
import { readScan } from '../../application/read-scan';
import { findOrCreateHandlingUnits } from '../../infra/handling-unit-repository';
import { insertLocation } from '../../infra/location-repository';
import { findOrCreateLots } from '../../infra/lot-repository';
import { homeTenant, tenantBranchId } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();

const BUSINESS_DATE = '2026-12-17';
const GTIN = '09506000134352';
const OTHER_GTIN = '10614141000415';
const GTIN_BAD_CHECK_DIGIT = '09506000134353';
const SSCC = '000000000000000017';
/** Every statement `readScan` sends on top of the lookups: the scoped transaction itself. */
const LOOKUP_STATEMENTS_MAX = 4;

const home = (): SeededTenant => homeTenant(database);
const clerk = () => home().users.corporate;

function foreignTenant(): SeededTenant {
  const tenant = database.fixture.tenants[1];
  if (!tenant) {
    throw new Error('the fixture needs a second tenant');
  }
  return tenant;
}

async function seedVariant(gtin: string): Promise<{ itemId: string; variantId: string }> {
  const item = sampleItem({ code: `ITEM-${uuidv7().slice(-6)}`, name: 'Sample item' });
  const variant = sampleVariant(item.id, { gtin });
  await asUser(database, clerk(), (tx) =>
    applyItemChange({ tx, tenantId: clerk().tenantId, change: { item, variant } }),
  );
  return { itemId: item.id, variantId: variant.id };
}

async function seedLot(itemId: string, code: string): Promise<string> {
  const stored = await asUser(database, clerk(), (tx) =>
    findOrCreateLots(tx, writeStamp(clerk()), [
      {
        itemId,
        code,
        originPartyId: null,
        originLotCode: null,
        manufactureDate: null,
        expiryDate: null,
        retestDate: null,
      },
    ]),
  );
  const lotId = stored.get(itemId)?.get(code)?.id;
  if (lotId === undefined) {
    throw new Error(`lot ${code} was not stored`);
  }
  return lotId;
}

async function seedUnit(tenant: SeededTenant, code: string): Promise<string> {
  const user = tenant.users.corporate;
  const stored = await asUser(database, user, (tx) =>
    findOrCreateHandlingUnits(tx, writeStamp(user), [
      { branchId: tenantBranchId(tenant, 0), code, typeKey: 'type_box', parentCode: null },
    ]),
  );
  const unitId = stored.get(code)?.id;
  if (unitId === undefined) {
    throw new Error(`handling unit ${code} was not stored`);
  }
  return unitId;
}

async function seedPlace(path: string): Promise<string> {
  const id = uuidv7();
  await asUser(database, clerk(), (tx) =>
    insertLocation(tx, {
      id,
      branchId: tenantBranchId(home(), 0),
      parentId: null,
      locationType: 'storage',
      code: path,
      name: path,
      path,
      tenantId: clerk().tenantId,
      actorId: clerk().id,
      at: new Date(),
    }),
  );
  return id;
}

function scan(scanned: string) {
  return readScan(stockReaderOf(database, clerk()), { scanned }, BUSINESS_DATE);
}

describe('scan resolver', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('INV-FA04 TC1 a GTIN and a batch give the variant and the lot, and both elements are kept', async () => {
    const { itemId, variantId } = await seedVariant(GTIN);
    const lotId = await seedLot(itemId, 'B1');
    const result = await scan(`(01)${GTIN}(10)B1`);
    expect(result.references.map((reference) => reference.kind)).toEqual(['variant', 'lot']);
    expect(result.references[0]).toMatchObject({ kind: 'variant', variantId, gtin: GTIN });
    expect(result.references[1]).toMatchObject({ kind: 'lot', lotId, code: 'B1' });
    expect(result.gs1Elements).toEqual([
      { applicationIdentifier: '01', value: GTIN },
      { applicationIdentifier: '10', value: 'B1' },
    ]);
  });

  it('INV-FA04 TC1 a batch that belongs to another item is not matched', async () => {
    await seedVariant(GTIN);
    const other = await seedVariant(OTHER_GTIN);
    await seedLot(other.itemId, 'B1');
    const result = await scan(`(01)${GTIN}(10)B1`);
    expect(result.references.map((reference) => reference.kind)).toEqual(['variant']);
  });

  it('INV-FA04 TC1 an SSCC gives the handling unit with that code', async () => {
    const unitId = await seedUnit(home(), SSCC);
    const result = await scan(`(00)${SSCC}`);
    expect(result.references).toEqual([
      { kind: 'handling_unit', handlingUnitId: unitId, code: SSCC, typeKey: 'type_box' },
    ]);
  });

  it('INV-FA04 TC2 a unit code gives one handling unit and no GS1 elements', async () => {
    const unitId = await seedUnit(home(), 'HU-7');
    const result = await scan('HU-7');
    expect(result.gs1Elements).toBeNull();
    expect(result.references).toEqual([
      { kind: 'handling_unit', handlingUnitId: unitId, code: 'HU-7', typeKey: 'type_box' },
    ]);
  });

  it('INV-FA04 TC3 a place path in other letters gives one place', async () => {
    const locationId = await seedPlace('WH1/A/01');
    const result = await scan('wh1/a/01');
    expect(result.references).toEqual([{ kind: 'location', locationId, path: 'WH1/A/01' }]);
  });

  it('INV-FA04 TC4 another tenant unit code gives no references', async () => {
    await seedUnit(foreignTenant(), 'HU-OTHER');
    const result = await scan('HU-OTHER');
    expect(result.references).toEqual([]);
  });

  it('INV-FA04 TC5 a GTIN with a bad check digit is refused on scanned, naming the identifier', async () => {
    const refused = await scan(`(01)${GTIN_BAD_CHECK_DIGIT}`).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(WriteError);
    expect(refused).toMatchObject({
      code: WriteErrorCode.invalid,
      fields: [{ field: 'scanned', message: expect.stringContaining('identifier 01') }],
    });
  });

  it('INV-FA04 TC6 any scan runs at most four lookup statements', async () => {
    const { itemId } = await seedVariant(GTIN);
    await seedLot(itemId, 'B1');
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsOf = async (scanned: string) => {
        const before = counting.statements();
        await readScan(counting.reader, { scanned }, BUSINESS_DATE);
        return counting.statements() - before;
      };
      const overhead = await statementsOf('(17)261231');
      const gs1 = await statementsOf(`(01)${GTIN}(10)B1(00)${SSCC}`);
      const code = await statementsOf('b1');
      expect(gs1 - overhead).toBeLessThanOrEqual(LOOKUP_STATEMENTS_MAX);
      expect(code - overhead).toBeLessThanOrEqual(LOOKUP_STATEMENTS_MAX);
    } finally {
      await counting.end();
    }
  });

  it('INV-FA04 TC6 a scan that matches nothing has no references', async () => {
    const result = await scan('NOTHING-HERE');
    expect(result).toEqual({ scanned: 'NOTHING-HERE', gs1Elements: null, references: [] });
  });
});
