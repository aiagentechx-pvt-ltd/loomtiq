import { asc, count } from 'drizzle-orm';
import { handlingUnitErrors, inventoryCommandLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { nestHandlingUnitCommand, scrapCommand, transferHandlingUnitsCommand } from '../../index';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { movement, stockKey } from '../../infra/schema';
import {
  balanceOf,
  clerk,
  countRows,
  runCommand,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  DAY,
  factoryAt,
  nar,
  pallet,
  receiveAt,
  refusalMatcher,
  unitItem,
  unitReads,
  type Parent,
} from './handling-unit-fixtures';

const LARGE_TREE_TIMEOUT_MS = 180_000;
const linesMax = inventoryCommandLimits.linesMax;
const ALREADY_THERE = 'The handling unit already sits there.';
/** The fixture's default grants have no nest permission; nest calls name it. */
const NEST_GRANTED = new Set(['inventory.handling-unit.save']);

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit, parentUpdatesOf } = unitReads(database);

/** Receives 10 into a box, maybe on a pallet, and returns the box's stock key. */
async function receiveBox(
  placeId: string,
  box: { code: string; parent?: Parent },
  branch: 0 | 1 = 0,
): Promise<string> {
  const { data: received } = await receiveAt(branch, [
    {
      itemId: await unitItem(),
      variantId: null,
      quantity: nar('10'),
      toLocationId: placeId,
      handlingUnit: { code: box.code, typeKey: 'type_box', parent: box.parent ?? null },
    },
  ]);
  const [line] = received.lines;
  if (line === undefined) {
    throw new Error(`The receipt into ${box.code} returned no line.`);
  }
  return line.toStockKeyId;
}

/** Scraps the 10 a box holds, so the box (and a pallet holding only it) has no place. */
function emptyBox(stockKeyId: string) {
  return runCommand(scrapCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate: DAY,
    reasonCode: 'write_off',
    lines: [{ stockKeyId, quantity: nar('10') }],
  });
}

function nest(
  body: { handlingUnitId: string; parentHandlingUnitId: string | null },
  options: { commandId?: string; branch?: 0 | 1 } = {},
) {
  return runCommand(
    nestHandlingUnitCommand(factoryAt(options.branch)),
    { commandId: options.commandId ?? uuidv7(), ...body },
    NEST_GRANTED,
  );
}

async function snapshot() {
  const units = await asUser(database, clerk(), (tx) =>
    tx
      .select({
        code: handlingUnit.code,
        parent: handlingUnit.parentHandlingUnitId,
        version: handlingUnit.version,
      })
      .from(handlingUnit)
      .orderBy(asc(handlingUnit.code)),
  );
  const [audits] = await asUser(database, clerk(), (tx) =>
    tx.select({ total: count() }).from(auditEntryProbe),
  );
  return {
    units,
    audits: audits?.total ?? 0,
    movements: await countRows(movement),
    keys: await countRows(stockKey),
  };
}

describe('nest a handling unit in another', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-M2-T14b TC1 puts a box on an empty pallet with one audited row, and a null parent takes it off', async () => {
    const bay = await seedLocation('storage');
    await emptyBox(await receiveBox(bay, { code: 'B1', parent: pallet('P1') }));
    const boxKey = await receiveBox(bay, { code: 'B2' });
    const palletRow = await storedUnit('P1');
    const box = await storedUnit('B2');
    const movementsBefore = await countRows(movement);

    const { data: nested } = await nest({
      handlingUnitId: box.id,
      parentHandlingUnitId: palletRow.id,
    });

    expect(nested).toMatchObject({ handlingUnitId: box.id, parentHandlingUnitId: palletRow.id });
    expect(await storedUnit('B2')).toMatchObject({
      parentHandlingUnitId: palletRow.id,
      version: box.version + 1,
    });
    expect(await parentUpdatesOf(box.id)).toEqual([{ before: null, after: palletRow.id }]);
    expect(await countRows(movement)).toBe(movementsBefore);
    expect(await balanceOf(boxKey)).toBe('10.000000');

    await nest({ handlingUnitId: box.id, parentHandlingUnitId: null });

    expect(await storedUnit('B2')).toMatchObject({
      parentHandlingUnitId: null,
      version: box.version + 2,
    });
    expect(await parentUpdatesOf(box.id)).toHaveLength(2);
  });

  it('INV-M2-T14b TC2 refuses a box whose stock sits elsewhere than the pallet, and accepts an empty box', async () => {
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    await receiveBox(bay, { code: 'B1' });
    await receiveBox(rack, { code: 'B2', parent: pallet('P1') });
    await emptyBox(await receiveBox(bay, { code: 'E1' }));
    const palletRow = await storedUnit('P1');
    const before = await snapshot();

    await expect(
      nest({ handlingUnitId: (await storedUnit('B1')).id, parentHandlingUnitId: palletRow.id }),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'parentHandlingUnitId' }],
    });
    expect(await snapshot()).toEqual(before);

    const emptied = await storedUnit('E1');
    await nest({ handlingUnitId: emptied.id, parentHandlingUnitId: palletRow.id });
    expect(await storedUnit('E1')).toMatchObject({ parentHandlingUnitId: palletRow.id });
  });

  it('INV-M2-T14b TC3 refuses a parent whose type does not list the child type', async () => {
    const bay = await seedLocation('storage');
    await receiveBox(bay, { code: 'B1' });
    await receiveBox(bay, { code: 'B2' });
    const before = await snapshot();

    await expect(
      nest({
        handlingUnitId: (await storedUnit('B1')).id,
        parentHandlingUnitId: (await storedUnit('B2')).id,
      }),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.nestingNotAllowed.code,
      fields: [{ field: 'parentHandlingUnitId' }],
    });
    expect(await snapshot()).toEqual(before);
  });

  it(
    'INV-M2-T14b TC4 refuses a nest that would pass the line limit in one tree, naming the pallet',
    async () => {
      const itemId = await unitItem(true);
      const bay = await seedLocation('storage');
      const cartonLines = (carton: string, parent: Parent, lotCount: number) =>
        Array.from({ length: lotCount }, (_, index) => ({
          itemId,
          variantId: null,
          quantity: nar('1'),
          toLocationId: bay,
          handlingUnit: { code: carton, typeKey: 'type_carton', parent },
          lot: { code: `${carton}-L${index + 1}` },
        }));
      const firstCount = 300;
      await receiveAt(0, cartonLines('C1', pallet('P1'), firstCount));
      await receiveAt(0, cartonLines('C2', null, linesMax + 1 - firstCount));
      const before = await snapshot();

      await expect(
        nest({
          handlingUnitId: (await storedUnit('C2')).id,
          parentHandlingUnitId: (await storedUnit('P1')).id,
        }),
      ).rejects.toMatchObject({
        refusalCode: handlingUnitErrors.full.code,
        fields: [
          {
            field: 'parentHandlingUnitId',
            message: expect.stringContaining(`P1: ${linesMax + 1} > ${linesMax}`),
          },
        ],
      });
      expect(await snapshot()).toEqual(before);
    },
    LARGE_TREE_TIMEOUT_MS,
  );

  it.each([
    {
      name: 'an unknown parent',
      body: async () => ({
        handlingUnitId: (await storedUnit('B2')).id,
        parentHandlingUnitId: uuidv7(),
      }),
      field: 'parentHandlingUnitId',
      refusal: undefined,
      message: 'The parent handling unit was not found.',
    },
    {
      name: 'an unknown unit',
      body: async () => ({ handlingUnitId: uuidv7(), parentHandlingUnitId: null }),
      field: 'handlingUnitId',
      refusal: undefined,
      message: 'The handling unit was not found.',
    },
    {
      name: "another branch's unit",
      body: async () => ({
        handlingUnitId: (await storedUnit('X1')).id,
        parentHandlingUnitId: (await storedUnit('P1')).id,
      }),
      field: 'handlingUnitId',
      refusal: handlingUnitErrors.notHere.code,
    },
    {
      name: "another branch's parent",
      body: async () => ({
        handlingUnitId: (await storedUnit('B2')).id,
        parentHandlingUnitId: (await storedUnit('Q1')).id,
      }),
      field: 'parentHandlingUnitId',
      refusal: handlingUnitErrors.notHere.code,
    },
    {
      name: 'the parent it already has',
      body: async () => ({
        handlingUnitId: (await storedUnit('B1')).id,
        parentHandlingUnitId: (await storedUnit('P1')).id,
      }),
      field: 'parentHandlingUnitId',
      refusal: undefined,
      message: ALREADY_THERE,
    },
    {
      name: 'no parent when it has none',
      body: async () => ({
        handlingUnitId: (await storedUnit('B2')).id,
        parentHandlingUnitId: null,
      }),
      field: 'parentHandlingUnitId',
      refusal: undefined,
      message: ALREADY_THERE,
    },
  ])('INV-M2-T14b TC5 refuses $name at its field', async (refused) => {
    const bay = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    await receiveBox(bay, { code: 'B1', parent: pallet('P1') });
    await receiveBox(bay, { code: 'B2' });
    await receiveBox(elsewhere, { code: 'X1' }, 1);
    await receiveBox(elsewhere, { code: 'X2', parent: pallet('Q1') }, 1);
    const request = await refused.body();
    const before = await snapshot();

    // Rows without a refusal code are told apart by their message, so each can fail on its own.
    await expect(nest(request)).rejects.toMatchObject(refusalMatcher(refused));
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T14b TC6 moves a nested box with its pallet', async () => {
    const bay = await seedLocation('storage');
    const rack = await seedLocation('storage');
    await receiveBox(bay, { code: 'B1', parent: pallet('P1') });
    const boxKey = await receiveBox(bay, { code: 'B2' });
    const palletRow = await storedUnit('P1');
    const box = await storedUnit('B2');
    await nest({ handlingUnitId: box.id, parentHandlingUnitId: palletRow.id });

    const { data: moved } = await runCommand(transferHandlingUnitsCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      lines: [{ handlingUnitId: palletRow.id, toLocationId: rack }],
    });

    const boxLine = moved.lines.find((line) => line.handlingUnitId === box.id);
    if (boxLine === undefined) {
      throw new Error(`The pallet's move has no line for box ${box.code}.`);
    }
    expect(boxLine.fromStockKeyId).toBe(boxKey);
    expect(await balanceOf(boxKey)).toBe('0.000000');
    expect(await balanceOf(boxLine.toStockKeyId)).toBe('10.000000');
  });

  it('INV-M2-T14b TC7 refuses units of another branch, nothing stored', async () => {
    const bay = await seedLocation('storage');
    await emptyBox(await receiveBox(bay, { code: 'B1', parent: pallet('P1') }));
    await receiveBox(bay, { code: 'B2' });
    const before = await snapshot();

    await expect(
      nest(
        {
          handlingUnitId: (await storedUnit('B2')).id,
          parentHandlingUnitId: (await storedUnit('P1')).id,
        },
        { branch: 1 },
      ),
    ).rejects.toMatchObject({
      refusalCode: handlingUnitErrors.notHere.code,
      fields: [{ field: 'handlingUnitId' }],
    });
    expect(await snapshot()).toEqual(before);
  });

  it('INV-M2-T14b TC7 replays a nest and refuses a changed body', async () => {
    const bay = await seedLocation('storage');
    await emptyBox(await receiveBox(bay, { code: 'B1', parent: pallet('P1') }));
    await receiveBox(bay, { code: 'B2' });
    const box = await storedUnit('B2');
    const body = { handlingUnitId: box.id, parentHandlingUnitId: (await storedUnit('P1')).id };
    const commandId = uuidv7();

    const first = await nest(body, { commandId });
    const afterFirst = await snapshot();
    const replayed = await nest(body, { commandId });

    expect(replayed.data).toEqual(first.data);
    expect(await snapshot()).toEqual(afterFirst);
    expect(await parentUpdatesOf(box.id)).toHaveLength(1);
    await expect(
      nest({ handlingUnitId: box.id, parentHandlingUnitId: null }, { commandId }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });
});
