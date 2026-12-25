import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededTenant, type SeededUser } from '@loomtiq/testing';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { applyItemChange } from '../../index';
import { readScan } from '../../application/read-scan';
import { findOrCreateHandlingUnits } from '../../infra/handling-unit-repository';
import { insertLocation } from '../../infra/location-repository';
import { findOrCreateLots } from '../../infra/lot-repository';
import { location } from '../../infra/schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { sampleItem, sampleVariant } from './item-copy-fixtures';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();

const BUSINESS_DATE = '2026-12-17';
const GTIN = '09506000134352';
const OTHER_GTIN = '10614141000415';
/** A GTIN-13 as master data stores it; a GS1 (01) label carries it with a leading zero. */
const EAN_13 = '9506000134352';
const GTIN_BAD_CHECK_DIGIT = '09506000134353';
const SSCC = '000000000000000017';
/** The documented bound: one lookup per kind (variant or unit, lot, place). */
const LOOKUP_STATEMENTS_MAX = 3;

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
        expirySource: null,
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

async function seedUnit(
  tenant: SeededTenant,
  code: string,
  branchIndex: 0 | 1 = 0,
): Promise<string> {
  const user = tenant.users.corporate;
  const stored = await asUser(database, user, (tx) =>
    findOrCreateHandlingUnits(tx, writeStamp(user), [
      {
        branchId: tenantBranchId(tenant, branchIndex),
        code,
        typeKey: 'type_box',
        parentCode: null,
      },
    ]),
  );
  const unitId = stored.get(code)?.id;
  if (unitId === undefined) {
    throw new Error(`handling unit ${code} was not stored`);
  }
  return unitId;
}

async function seedPlace(code: string, parentId: string | null, path: string): Promise<string> {
  const id = uuidv7();
  await asUser(database, clerk(), (tx) =>
    insertLocation(tx, {
      id,
      branchId: tenantBranchId(home(), 0),
      parentId,
      locationType: 'storage',
      code,
      name: code,
      path,
      tenantId: clerk().tenantId,
      actorId: clerk().id,
      at: new Date(),
    }),
  );
  return id;
}

/** The real tree WH1 > A > 01; returns the id of the leaf, whose path is `WH1/A/01`. */
async function seedRack(): Promise<string> {
  const warehouse = await seedPlace('WH1', null, 'WH1');
  const aisle = await seedPlace('A', warehouse, 'WH1/A');
  return seedPlace('01', aisle, 'WH1/A/01');
}

function scan(scanned: string, user: SeededUser = clerk()) {
  return readScan(stockReaderOf(database, user), { scanned }, BUSINESS_DATE);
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

  it('INV-FA04 extra a label GTIN with a leading zero finds a variant that stores the 13-digit EAN', async () => {
    const { variantId } = await seedVariant(EAN_13);
    const result = await scan(`(01)0${EAN_13}`);
    expect(result.references).toEqual([
      expect.objectContaining({ kind: 'variant', variantId, gtin: EAN_13 }),
    ]);
  });

  it('INV-FA04 extra a batch that belongs to another item is not matched', async () => {
    await seedVariant(GTIN);
    const other = await seedVariant(OTHER_GTIN);
    await seedLot(other.itemId, 'B1');
    const result = await scan(`(01)${GTIN}(10)B1`);
    expect(result.references.map((reference) => reference.kind)).toEqual(['variant']);
  });

  it('INV-FA04 extra an SSCC gives the handling unit with that code', async () => {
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

  it('INV-FA04 extra a lot code in other letters gives the lot', async () => {
    const { itemId } = await seedVariant(GTIN);
    const lotId = await seedLot(itemId, 'Lot-Mixed');
    const result = await scan('LOT-mixed');
    expect(result.references).toEqual([expect.objectContaining({ kind: 'lot', lotId })]);
  });

  it('INV-FA04 TC3 a place path in other letters gives one place', async () => {
    const locationId = await seedRack();
    const result = await scan('wh1/a/01');
    expect(result.references).toEqual([{ kind: 'location', locationId, path: 'WH1/A/01' }]);
  });

  it('INV-FA04 extra an inactive place is not returned', async () => {
    const locationId = await seedRack();
    await asUser(database, clerk(), (tx) =>
      tx.update(location).set({ active: false }).where(eq(location.id, locationId)),
    );
    const result = await scan('WH1/A/01');
    expect(result.references).toEqual([]);
  });

  it('INV-FA04 extra a variant of an inactive item is not returned', async () => {
    const item = sampleItem({ code: 'OFF-ITEM', active: false });
    await asUser(database, clerk(), (tx) =>
      applyItemChange({
        tx,
        tenantId: clerk().tenantId,
        change: { item, variant: sampleVariant(item.id, { gtin: GTIN }) },
      }),
    );
    const result = await scan(`(01)${GTIN}`);
    expect(result.references).toEqual([]);
  });

  it('INV-FA04 extra an inactive variant of an active item is not returned', async () => {
    const item = sampleItem({ code: 'ON-ITEM' });
    await asUser(database, clerk(), (tx) =>
      applyItemChange({
        tx,
        tenantId: clerk().tenantId,
        change: { item, variant: sampleVariant(item.id, { gtin: GTIN, active: false }) },
      }),
    );
    const result = await scan(`(01)${GTIN}`);
    expect(result.references).toEqual([]);
  });

  it('INV-FA04 extra a unit of another branch of the same tenant is not returned', async () => {
    await seedUnit(home(), 'HU-HERE', 0);
    await seedUnit(home(), 'HU-ELSEWHERE', 1);
    await seedUnit(home(), SSCC, 1);
    const branchUser = tenantBranchUser(home(), 0);
    const here = await scan('HU-HERE', branchUser);
    const elsewhere = await scan('HU-ELSEWHERE', branchUser);
    const sscc = await scan(`(00)${SSCC}`, branchUser);
    expect(here.references).toHaveLength(1);
    expect(elsewhere.references).toEqual([]);
    expect(sscc.references).toEqual([]);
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

  it('INV-FA04 TC6 any scan runs at most three lookup statements, whatever the matches', async () => {
    const first = await seedVariant(GTIN);
    const second = await seedVariant(OTHER_GTIN);
    await seedLot(first.itemId, 'B1');
    await seedLot(second.itemId, 'B1');
    await seedUnit(home(), 'B1');
    await seedUnit(home(), SSCC);
    await seedPlace('B1', null, 'B1');
    const counting = countingReaderOf(database, clerk());
    try {
      // The bound counts lookups: the difference to a scan that looks nothing up leaves out the
      // transaction's own begin, set_config and commit statements.
      const statementsOf = async (scanned: string) => {
        const before = counting.statements();
        const result = await readScan(counting.reader, { scanned }, BUSINESS_DATE);
        return { statements: counting.statements() - before, references: result.references };
      };
      const overhead = (await statementsOf('(17)261231')).statements;
      const gs1 = await statementsOf(`(01)${GTIN}(10)B1(00)${SSCC}`);
      const code = await statementsOf('b1');
      expect(gs1.references).toHaveLength(3);
      expect(code.references).toHaveLength(4);
      expect(gs1.statements - overhead).toBeLessThanOrEqual(LOOKUP_STATEMENTS_MAX);
      expect(code.statements - overhead).toBeLessThanOrEqual(LOOKUP_STATEMENTS_MAX);
    } finally {
      await counting.end();
    }
  });

  it('INV-FA04 extra a scan that matches nothing has no references', async () => {
    const result = await scan('NOTHING-HERE');
    expect(result).toEqual({ scanned: 'NOTHING-HERE', gs1Elements: null, references: [] });
  });
});
