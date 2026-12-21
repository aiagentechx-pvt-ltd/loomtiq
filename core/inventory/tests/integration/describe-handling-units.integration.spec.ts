import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { describeHandlingUnits } from '../../index';
import { balance } from '../../infra/schema';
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

const pallet = (code: string) => ({ code, typeKey: 'type_pallet' });
const box = (code: string) => ({ code, typeKey: 'type_box' });

function line(input: {
  itemId: string;
  placeId: string;
  unit: object;
  parent: object | null;
  value: string;
}) {
  return {
    itemId: input.itemId,
    variantId: null,
    quantity: nar(input.value),
    toLocationId: input.placeId,
    handlingUnit: { ...input.unit, parent: input.parent },
  };
}

function describeUnits(unitIds: string[], user = clerk()) {
  return asUser(database, user, (tx) => describeHandlingUnits(tx, unitIds));
}

describe('describe handling units', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  /** A box B1 with two keys, nested in the pallet P1, which holds nothing of its own. */
  async function boxWithTwoKeysOnPallet() {
    const placeId = await seedLocation('storage');
    const itemA = await unitItem();
    const itemB = await unitItem();
    await receiveAt(0, [
      line({ itemId: itemA, placeId, unit: box('B1'), parent: pallet('P1'), value: '6' }),
      line({ itemId: itemB, placeId, unit: box('B1'), parent: pallet('P1'), value: '2' }),
    ]);
    return { placeId, boxUnit: await storedUnit('B1'), palletUnit: await storedUnit('P1') };
  }

  it('FGD-T03 TC4 shows a box and its pallet each with parent, place and the keys of the whole tree', async () => {
    const { placeId, boxUnit, palletUnit } = await boxWithTwoKeysOnPallet();

    const facts = await describeUnits([boxUnit.id, palletUnit.id]);

    const boxFacts = facts.get(boxUnit.id);
    const palletFacts = facts.get(palletUnit.id);
    expect(boxFacts).toMatchObject({
      code: 'B1',
      typeKey: 'type_box',
      branchId: branchId(),
      parentId: palletUnit.id,
      place: { id: placeId },
    });
    expect(palletFacts).toMatchObject({
      code: 'P1',
      typeKey: 'type_pallet',
      parentId: null,
      place: { id: placeId },
    });
    expect(boxFacts?.contents.map((content) => content.onHand).sort()).toEqual(['2', '6']);
    expect(boxFacts?.contents.every((content) => content.status === 'available')).toBe(true);
    expect(boxFacts?.contents.every((content) => content.reserved === '0')).toBe(true);
    expect(palletFacts?.contents).toEqual(boxFacts?.contents);
  });

  it('FGD-T03 TC4 gives an empty box no place and no keys', async () => {
    const placeId = await seedLocation('storage');
    const itemId = await unitItem();
    await receiveAt(0, [line({ itemId, placeId, unit: box('E1'), parent: null, value: '4' })]);
    const emptyBox = await storedUnit('E1');
    await asUser(database, clerk(), (tx) => tx.update(balance).set({ qtyBase: '0' }));

    const facts = await describeUnits([emptyBox.id]);

    expect(facts.get(emptyBox.id)).toMatchObject({ place: null, contents: [] });
  });

  it('FGD-T03 TC4 leaves out a unit of another tenant and an unknown id', async () => {
    const { boxUnit } = await boxWithTwoKeysOnPallet();
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    const ofOther = await describeUnits([boxUnit.id], tenantBranchUser(otherTenant, 0));
    const unknown = await describeUnits([uuidv7()]);

    expect(ofOther.size).toBe(0);
    expect(unknown.size).toBe(0);
  });

  it('FGD-T03 TC4 names the branch of a unit outside the scope, with no place and no keys', async () => {
    const { boxUnit } = await boxWithTwoKeysOnPallet();
    const [home] = database.fixture.tenants;
    if (!home) {
      throw new Error('the fixture needs a tenant');
    }

    const facts = await describeUnits([boxUnit.id], tenantBranchUser(home, 1));

    expect(facts.get(boxUnit.id)).toMatchObject({
      branchId: branchId(0),
      place: null,
      contents: [],
    });
  });

  it('FGD-T03 TC4 sends the same number of statements for one unit and for several', async () => {
    const placeId = await seedLocation('storage');
    const itemId = await unitItem();
    await receiveAt(
      0,
      ['U1', 'U2', 'U3', 'U4'].map((code) =>
        line({ itemId, placeId, unit: box(code), parent: pallet('PX'), value: '1' }),
      ),
    );
    const units = await Promise.all(['U1', 'U2', 'U3', 'U4'].map((code) => storedUnit(code)));
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsFor = async (unitIds: string[]) => {
        const { db, auth, resolver } = counting.reader;
        const before = counting.statements();
        await withScopedTransaction(db, auth, resolver, (tx) => describeHandlingUnits(tx, unitIds));
        return counting.statements() - before;
      };
      await statementsFor([units[0]?.id ?? '']);
      const one = await statementsFor([units[0]?.id ?? '']);
      const several = await statementsFor(units.map((unit) => unit.id));
      expect(several).toBe(one);
    } finally {
      await counting.end();
    }
  });

  it('FGD-T03 TC4 names a reserved quantity', async () => {
    const { boxUnit } = await boxWithTwoKeysOnPallet();
    await asUser(database, clerk(), (tx) =>
      tx.update(balance).set({ reservedBase: '1' }).where(eq(balance.qtyBase, '6')),
    );

    const facts = await describeUnits([boxUnit.id]);

    expect(
      facts
        .get(boxUnit.id)
        ?.contents.map((content) => content.reserved)
        .sort(),
    ).toEqual(['0', '1']);
  });
});
