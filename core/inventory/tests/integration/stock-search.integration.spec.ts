import { eq, inArray } from 'drizzle-orm';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readStock } from '../../index';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { clerk, seedLocation, useFixtureDatabase } from './inventory-fixtures';
import { nar, pallet, receiveAt, unitItem } from './handling-unit-fixtures';
import { stockReadPorts, stockReaderOf } from './stock-read-fixture';

const readPorts = stockReadPorts();
const database = useTestDatabase();
useFixtureDatabase(database);

/** The unit codes of the stock lines a search finds, by code. */
async function unitsFound(search: string, user = clerk()) {
  const { rows } = await readStock(stockReaderOf(database, user), readPorts, {
    search,
    pageSize: 50,
  });
  return rows.map((row) => row.handlingUnit?.code).sort();
}

/** Receives one box with its lot, in a pallet when one is given. */
async function receiveBox(input: {
  itemId: string;
  code: string;
  lotCode: string;
  palletCode?: string;
  branch?: 0 | 1;
}) {
  const { itemId, code, lotCode, palletCode, branch = 0 } = input;
  await receiveAt(branch, [
    {
      itemId,
      variantId: null,
      quantity: nar('5'),
      toLocationId: await seedLocation('storage', branch),
      lot: { code: lotCode },
      handlingUnit: {
        code,
        typeKey: 'type_box',
        parent: palletCode === undefined ? null : pallet(palletCode),
      },
    },
  ]);
}

/** Puts each unit inside the one before it. No unit type of the fixtures nests this deep, so the rows are set directly. */
async function nestInOrder(codes: readonly string[]) {
  await asUser(database, clerk(), async (tx) => {
    const units = await tx
      .select({ id: handlingUnit.id, code: handlingUnit.code })
      .from(handlingUnit)
      .where(inArray(handlingUnit.code, [...codes]));
    const idOf = new Map(units.map(({ id, code }) => [code, id]));
    for (const [index, code] of codes.entries()) {
      await tx
        .update(handlingUnit)
        .set({ parentHandlingUnitId: idOf.get(codes[index - 1] ?? '') ?? null })
        .where(eq(handlingUnit.code, code));
    }
  });
}

describe('stock search', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1885 TC1 finds stock by part of the code of its handling unit, in any case', async () => {
    const itemId = await unitItem(true);
    await receiveBox({ itemId, code: 'ROLL-771', lotCode: 'DYE-1' });
    await receiveBox({ itemId, code: 'ROLL-880', lotCode: 'DYE-2' });

    expect(await unitsFound('roll-77')).toEqual(['ROLL-771']);
    expect(await unitsFound('ROLL')).toEqual(['ROLL-771', 'ROLL-880']);
  });

  it('#1885 TC2 finds stock by part of the code of its lot', async () => {
    const itemId = await unitItem(true);
    await receiveBox({ itemId, code: 'ROLL-1', lotCode: 'DYE-901' });
    await receiveBox({ itemId, code: 'ROLL-2', lotCode: 'DYE-902' });

    expect(await unitsFound('dye-902')).toEqual(['ROLL-2']);
  });

  it('#1885 TC3 finds the stock of the units nested in the one searched', async () => {
    const itemId = await unitItem(true);
    await receiveBox({ itemId, code: 'BOX-1', lotCode: 'DYE-1', palletCode: 'PAL-55' });
    await receiveBox({ itemId, code: 'BOX-2', lotCode: 'DYE-1' });

    expect(await unitsFound('PAL-55')).toEqual(['BOX-1']);
  });

  it('#1885 TC3 finds the stock of the innermost of five nested units', async () => {
    const itemId = await unitItem(true);
    const codes = ['OUTER', 'LEVEL-2', 'LEVEL-3', 'LEVEL-4', 'INNER'];
    for (const code of codes) await receiveBox({ itemId, code, lotCode: 'DYE-1' });
    await nestInOrder(codes);

    expect(await unitsFound('OUTER')).toEqual([...codes].sort());
  });

  it('#1885 TC1 takes the text as typed: an underscore is not any character', async () => {
    const itemId = await unitItem(true);
    await receiveBox({ itemId, code: 'ROLL-1', lotCode: 'DYE-1' });
    await receiveBox({ itemId, code: 'ROLL_2', lotCode: 'DYE-1' });

    expect(await unitsFound('ROLL_')).toEqual(['ROLL_2']);
  });

  it("#1885 TC4 stays inside the caller's branches and tenant", async () => {
    const itemId = await unitItem(true);
    await receiveBox({ itemId, code: 'ROLL-1', lotCode: 'DYE-7' });
    await receiveBox({ itemId, code: 'ROLL-2', lotCode: 'DYE-7', branch: 1 });
    const home = homeTenant(database);
    const stranger = database.fixture.tenants[1]?.users.corporate;
    if (stranger === undefined) throw new Error('The fixture needs a second tenant.');

    expect(await unitsFound('ROLL', tenantBranchUser(home, 0))).toEqual(['ROLL-1']);
    expect(await unitsFound('DYE-7', tenantBranchUser(home, 0))).toEqual(['ROLL-1']);
    expect(await unitsFound('ROLL', stranger)).toEqual([]);
  });

  it('#1885 TC5 still finds stock by its item', async () => {
    const itemId = await unitItem(true);
    await receiveBox({ itemId, code: 'ROLL-1', lotCode: 'DYE-1' });

    expect(await unitsFound('ITEM')).toEqual(['ROLL-1']);
    expect(await unitsFound('nothing like it')).toEqual([]);
  });
});
