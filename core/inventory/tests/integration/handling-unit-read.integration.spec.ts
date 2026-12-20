import { handlingUnitViewSchema, inventoryCommandLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { receiveStockCommand, scrapCommand } from '../../index';
import { readHandlingUnit } from '../../application/read-handling-unit';
import { handlingUnitTypesPackSchema } from '../../domain';
import { internStockKey } from '../../infra/stock-key-repository';
import { balance } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { DAY, nar, unitItem, unitReads } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReaderOf, stockReadPorts } from './stock-read-fixture';
import { availableOwnKey, writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);
const { storedUnit } = unitReads(database);

const BIG_UNIT_LINES = 50;
const SMALL_UNIT_LINES = 2;

/** A pallet holds boxes and stock of its own; a box and a carton hold stock. */
const readPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: [],
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_pallet',
          messageKey: 'pack.pallet',
          maxContentKeys: 5,
          mayContain: ['type_box'],
        },
        { key: 'type_box', messageKey: 'pack.box', maxContentKeys: 5 },
        {
          key: 'type_carton',
          messageKey: 'pack.carton',
          maxContentKeys: inventoryCommandLimits.linesMax,
        },
      ],
    }).types,
  }),
};

function receive(lines: unknown[]) {
  return runCommand(receiveStockCommand({ branchId: branchId(), ports: readPorts }), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: null,
    lines,
  });
}

function unitLine(input: {
  itemId: string;
  placeId: string;
  unit: { code: string; typeKey: string };
  parent?: { code: string; typeKey: string };
  lotCode?: string;
  value?: string;
}) {
  return {
    itemId: input.itemId,
    variantId: null,
    quantity: nar(input.value ?? '10'),
    toLocationId: input.placeId,
    ...(input.lotCode === undefined ? {} : { lot: { code: input.lotCode } }),
    handlingUnit: { ...input.unit, parent: input.parent ?? null },
  };
}

const pallet = (code: string) => ({ code, typeKey: 'type_pallet' });
const box = (code: string) => ({ code, typeKey: 'type_box' });

async function readUnitByCode(code: string, user = clerk()) {
  const { id } = await storedUnit(code);
  return readHandlingUnit(stockReaderOf(database, user), stockReadPorts(), id);
}

async function readView(code: string, user = clerk()) {
  const view = await readUnitByCode(code, user);
  if (view === null) {
    throw new Error(`Handling unit ${code} was not read.`);
  }
  return handlingUnitViewSchema.parse(view);
}

/** A pallet P1 at `placeId` with boxes D1 and D2 nested in it and its own stock of `ownItem`. */
async function palletWithTwoBoxes(placeId: string) {
  const boxItem = await unitItem();
  const ownItem = await unitItem();
  await receive([
    unitLine({ itemId: boxItem, placeId, unit: box('D1'), parent: pallet('P1') }),
    unitLine({ itemId: boxItem, placeId, unit: box('D2'), parent: pallet('P1') }),
  ]);
  await receive([unitLine({ itemId: ownItem, placeId, unit: pallet('P1'), value: '7' })]);
  return { boxItem, ownItem };
}

describe('handling unit read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INV-FA03 TC1 a pallet shows its two boxes, its own contents and its place', async () => {
    const placeId = await seedLocation('storage');
    const { ownItem } = await palletWithTwoBoxes(placeId);

    const view = await readView('P1');

    expect(view).toMatchObject({
      code: 'P1',
      typeKey: 'type_pallet',
      parent: null,
      attributes: [],
    });
    expect(view.children.map((child) => [child.code, child.typeKey])).toEqual([
      ['D1', 'type_box'],
      ['D2', 'type_box'],
    ]);
    expect(view.contents).toHaveLength(1);
    expect(view.contents[0]).toMatchObject({
      item: { id: ownItem },
      onHand: { value: '7', unit: 'NAR' },
      handlingUnit: { id: view.id, code: 'P1' },
    });
    expect(view.location).toMatchObject({ id: placeId });
  });

  it('INV-FA03 TC1 a box shows the pallet it sits in and the stock it holds', async () => {
    const placeId = await seedLocation('storage');
    const { boxItem } = await palletWithTwoBoxes(placeId);
    const palletUnit = await storedUnit('P1');

    const view = await readView('D1');

    expect(view.parent).toEqual({ id: palletUnit.id, code: 'P1', typeKey: 'type_pallet' });
    expect(view.children).toEqual([]);
    expect(view.contents.map((line) => line.item.id)).toEqual([boxItem]);
    expect(view.location).toMatchObject({ id: placeId });
  });

  it('INV-FA03 TC1 a pallet holding only boxes shows their place and no contents of its own', async () => {
    const placeId = await seedLocation('storage');
    await receive([
      unitLine({
        itemId: await unitItem(),
        placeId,
        unit: box('D1'),
        parent: pallet('P1'),
      }),
    ]);

    const view = await readView('P1');

    expect(view.contents).toEqual([]);
    expect(view.location).toMatchObject({ id: placeId });
  });

  it('INV-FA03 TC2 an empty unit has no location', async () => {
    const placeId = await seedLocation('storage');
    const itemId = await unitItem();
    const { data: received } = await receive([
      unitLine({ itemId, placeId, unit: box('D1'), parent: pallet('P1') }),
    ]);
    const [line] = received.lines;
    if (line === undefined) {
      throw new Error('The receipt returned no line.');
    }
    await runCommand(scrapCommand({ branchId: branchId(), ports: readPorts }), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'write_off',
      lines: [{ stockKeyId: line.toStockKeyId, quantity: nar('10') }],
    });

    const drumView = await readView('D1');
    const palletView = await readView('P1');

    expect(drumView.location).toBeNull();
    expect(drumView.contents).toEqual([]);
    expect(palletView.location).toBeNull();
  });

  it('INV-FA03 TC3 a unit of another tenant, an unknown id or a value that is not an id reads null', async () => {
    await palletWithTwoBoxes(await seedLocation('storage'));
    const { id } = await storedUnit('P1');
    const otherTenant = database.fixture.tenants[1];
    if (otherTenant === undefined) {
      throw new Error('the fixture needs a second tenant');
    }
    const asOtherTenant = stockReaderOf(database, otherTenant.users.corporate);
    const asHome = stockReaderOf(database, clerk());

    expect(await readHandlingUnit(asOtherTenant, stockReadPorts(), id)).toBeNull();
    expect(await readHandlingUnit(asHome, stockReadPorts(), uuidv7())).toBeNull();
    expect(await readHandlingUnit(asHome, stockReadPorts(), 'not-an-id')).toBeNull();
  });

  it('INV-FA03 TC3 a unit of another branch of the same tenant reads null', async () => {
    await palletWithTwoBoxes(await seedLocation('storage'));
    const { id } = await storedUnit('P1');
    const asOtherBranch = stockReaderOf(database, tenantBranchUser(homeTenant(database), 1));

    expect(await readHandlingUnit(asOtherBranch, stockReadPorts(), id)).toBeNull();
  });

  it("INV-FA03 TC4 another branch's stock in the unit is not shown", async () => {
    const placeId = await seedLocation('storage');
    await palletWithTwoBoxes(placeId);
    const { id: palletId } = await storedUnit('P1');
    const otherPlaceId = await seedLocation('storage', 1);
    const otherItemId = await seedItem({ unit: 'NAR' });
    const actor = clerk();
    await asUser(database, actor, async (tx) => {
      const { id: stockKeyId } = await internStockKey(tx, writeStamp(actor), {
        ...availableOwnKey({
          branchId: branchId(1),
          itemId: otherItemId,
          locationId: otherPlaceId,
        }),
        handlingUnitId: palletId,
      });
      await tx.insert(balance).values({
        tenantId: actor.tenantId,
        branchId: branchId(1),
        stockKeyId,
        qtyBase: '9',
        createdBy: actor.id,
        updatedBy: actor.id,
      });
    });

    const view = await readView('P1', tenantBranchUser(homeTenant(database), 0));

    expect(view.contents.map((line) => line.item.id)).not.toContain(otherItemId);
    expect(view.contents).toHaveLength(1);
    expect(view.location).toMatchObject({ id: placeId });
  });

  it('INV-FA03 TC5 a unit with 50 lines costs the statements of a unit with 2', async () => {
    const placeId = await seedLocation('storage');
    const itemId = await unitItem(true);
    const cartonLines = (code: string, count: number) =>
      Array.from({ length: count }, (_, index) =>
        unitLine({
          itemId,
          placeId,
          unit: { code, typeKey: 'type_carton' },
          lotCode: `${code}-L${index}`,
          value: '1',
        }),
      );
    await receive(cartonLines('SMALL', SMALL_UNIT_LINES));
    await receive(cartonLines('BIG', BIG_UNIT_LINES));
    const small = await storedUnit('SMALL');
    const big = await storedUnit('BIG');
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsOf = async (unitId: string, lineCount: number) => {
        const before = counting.statements();
        const view = await readHandlingUnit(counting.reader, stockReadPorts(), unitId);
        expect(view?.contents).toHaveLength(lineCount);
        return counting.statements() - before;
      };
      await statementsOf(small.id, SMALL_UNIT_LINES);
      const fewLines = await statementsOf(small.id, SMALL_UNIT_LINES);
      const manyLines = await statementsOf(big.id, BIG_UNIT_LINES);
      expect(manyLines).toBe(fewLines);
    } finally {
      await counting.end();
    }
  });
});
