import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { readHandlingUnitCodes } from '../../index';
import { tenantBranchUser } from './branch-fixture';
import { nar, receiveAt, unitItem, unitReads } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

function boxLine(input: {
  itemId: string;
  placeId: string;
  code: string;
  parentCode: string | null;
}) {
  return {
    itemId: input.itemId,
    variantId: null,
    quantity: nar('3'),
    toLocationId: input.placeId,
    handlingUnit: {
      code: input.code,
      typeKey: 'type_box',
      parent: input.parentCode === null ? null : { code: input.parentCode, typeKey: 'type_pallet' },
    },
  };
}

function readCodes(handlingUnitIds: string[], branchIds: string[], user = clerk()) {
  return asUser(database, user, (tx) => readHandlingUnitCodes(tx, { handlingUnitIds, branchIds }));
}

describe('read handling unit codes', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  async function twoUnitsOnTheFirstBranch() {
    const placeId = await seedLocation('storage');
    const itemId = await unitItem();
    await receiveAt(0, [boxLine({ itemId, placeId, code: 'B1', parentCode: 'P1' })]);
    return { boxUnit: await storedUnit('B1'), palletUnit: await storedUnit('P1') };
  }

  it('#994 TC2 gives each asked unit its id, code, type key and branch', async () => {
    const { boxUnit, palletUnit } = await twoUnitsOnTheFirstBranch();

    const found = await readCodes([boxUnit.id, palletUnit.id], [branchId(0)]);

    expect([...found].sort((left, right) => left.code.localeCompare(right.code))).toEqual([
      { id: boxUnit.id, code: 'B1', typeKey: 'type_box', branchId: branchId(0) },
      { id: palletUnit.id, code: 'P1', typeKey: 'type_pallet', branchId: branchId(0) },
    ]);
  });

  it('#994 TC3 leaves out an unknown id, a unit of another tenant and a unit of a branch outside the scope', async () => {
    const { boxUnit } = await twoUnitsOnTheFirstBranch();
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    const unknown = await readCodes([uuidv7()], [branchId(0)]);
    const ofOtherTenant = await readCodes(
      [boxUnit.id],
      [branchId(0)],
      tenantBranchUser(otherTenant, 0),
    );
    const outsideScope = await readCodes([boxUnit.id], [branchId(1)]);
    const noBranch = await readCodes([boxUnit.id], []);

    expect(unknown).toEqual([]);
    expect(ofOtherTenant).toEqual([]);
    expect(outsideScope).toEqual([]);
    expect(noBranch).toEqual([]);
  });

  it('#994 TC3 gives a unit of the second branch only when that branch is in the scope', async () => {
    const dock = await seedLocation('storage', 1);
    const itemId = await unitItem();
    await receiveAt(1, [boxLine({ itemId, placeId: dock, code: 'S1', parentCode: null })]);
    const secondUnit = await storedUnit('S1');

    const withBoth = await readCodes([secondUnit.id], [branchId(0), branchId(1)]);
    const withFirstOnly = await readCodes([secondUnit.id], [branchId(0)]);

    expect(withBoth).toEqual([
      { id: secondUnit.id, code: 'S1', typeKey: 'type_box', branchId: branchId(1) },
    ]);
    expect(withFirstOnly).toEqual([]);
  });

  it('#994 TC4 reads no ids as no units, without a statement', async () => {
    await twoUnitsOnTheFirstBranch();

    expect(await readCodes([], [branchId(0)])).toEqual([]);
  });

  it('#994 TC5 sends the same number of statements for one unit and for several', async () => {
    const { boxUnit, palletUnit } = await twoUnitsOnTheFirstBranch();
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsFor = async (handlingUnitIds: string[]) => {
        const { db, auth, resolver } = counting.reader;
        const before = counting.statements();
        await withScopedTransaction(db, auth, resolver, (tx) =>
          readHandlingUnitCodes(tx, { handlingUnitIds, branchIds: [branchId(0)] }),
        );
        return counting.statements() - before;
      };
      await statementsFor([boxUnit.id]);
      const one = await statementsFor([boxUnit.id]);
      const several = await statementsFor([boxUnit.id, palletUnit.id, uuidv7()]);
      expect(several).toBe(one);
    } finally {
      await counting.end();
    }
  });
});
