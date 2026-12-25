import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { deriveCommandId } from '@loomtiq/write';
import {
  applyItemChange,
  readHeldStockOfLot,
  readItemsToInspect,
  receiveStockCommand,
  scrapCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
  unpackCommand,
  type HeldStockOfLot,
} from '../../index';
import { DAY, factoryAt, nar, receiveAt } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { sampleItem, sampleVariant } from './item-copy-fixtures';
import { runTogether } from './meet-between-postings';

const database = useTestDatabase();
useFixtureDatabase(database);

const LOT_CODE = 'LOT-1';

/** An item with one variant, tracked by lot and kept in handling units, counted in pieces. */
async function lotItem() {
  const item = sampleItem({ code: `item_${uuidv7().slice(-12)}` });
  const variant = sampleVariant(item.id);
  unitCodeOf.set(item.baseUnitId, 'NAR');
  await asUser(database, clerk(), (tx) =>
    applyItemChange({ tx, tenantId: clerk().tenantId, change: { item, variant } }),
  );
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId: item.id,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: true,
  });
  return { itemId: item.id, variantId: variant.id, baseUnitId: item.baseUnitId };
}

function setInspectionRequired(itemId: string, inspectionRequired: boolean) {
  return runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired,
  });
}

interface Box {
  readonly itemId: string;
  readonly toLocationId: string;
  readonly boxCode: string;
  readonly variantId?: string;
  readonly lotCode?: string;
  readonly holdForInspection?: boolean;
}

function boxLine({ itemId, toLocationId, boxCode, ...options }: Box) {
  return {
    itemId,
    variantId: options.variantId ?? null,
    quantity: nar('10'),
    toLocationId,
    lot: { code: options.lotCode ?? LOT_CODE },
    handlingUnit: { code: boxCode, typeKey: 'type_box', parent: null },
    holdForInspection: options.holdForInspection ?? true,
  };
}

/** Receives ten pieces of the lot in a box and returns the stock key. */
async function receiveBox(box: Box, onBranch: 0 | 1 = 0): Promise<string> {
  const { data: received } = await receiveAt(onBranch, [boxLine(box)]);
  return received.lines[0]?.toStockKeyId ?? '';
}

const heldStockOf = (itemId: string, user: SeededUser = clerk()) =>
  asUser(database, user, (tx) =>
    readHeldStockOfLot(tx, {
      branchId: branchId(),
      itemId,
      variantId: null,
      lotCode: LOT_CODE,
    }),
  );

describe('what a report of output must know of its items and lots', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1868 TC1 gives only the items that must be inspected', async () => {
    const inspected = await seedItem({ unit: 'NAR' });
    const notInspected = await seedItem({ unit: 'NAR' });
    const withoutPolicy = await seedItem({ unit: 'NAR' });
    await setInspectionRequired(inspected, true);
    await setInspectionRequired(notInspected, false);

    const toInspect = await asUser(database, clerk(), (tx) =>
      readItemsToInspect(tx, [inspected, notInspected, withoutPolicy]),
    );

    expect(toInspect).toEqual(new Set([inspected]));
  });

  it('#1868 TC2 gives the held stock of the lot, loose and in a handling unit', async () => {
    const { itemId, baseUnitId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    const boxedKeyId = await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });
    const { data: unpacked } = await runCommand(
      unpackCommand(factoryAt()),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        lines: [{ stockKeyId: boxedKeyId, quantity: nar('3') }],
      },
      new Set(['inventory.unpack.save']),
    );

    const held = await heldStockOf(itemId);

    expect(held).toHaveLength(2);
    expect(held).toEqual(
      expect.arrayContaining([
        { stockKeyId: boxedKeyId, handlingUnitCode: 'BOX-1', onHand: '7.000000', baseUnitId },
        {
          stockKeyId: unpacked.lines[0]?.toStockKeyId,
          handlingUnitCode: null,
          onHand: '3.000000',
          baseUnitId,
        },
      ]),
    );
  });

  it('#1868 TC3 leaves out other items, variants and lots, available stock and an empty key', async () => {
    const { itemId, variantId } = await lotItem();
    const { itemId: otherItemId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    const heldKeyId = await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });
    await receiveBox({ itemId: otherItemId, toLocationId, boxCode: 'BOX-2' });
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-3', variantId });
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-4', lotCode: 'LOT-2' });
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-5', holdForInspection: false });
    const emptiedKeyId = await receiveBox({ itemId, toLocationId, boxCode: 'BOX-6' });
    await runCommand(scrapCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'damaged',
      lines: [{ stockKeyId: emptiedKeyId, quantity: nar('10') }],
    });

    const held = await heldStockOf(itemId);

    expect(held.map(({ stockKeyId }) => stockKeyId)).toEqual([heldKeyId]);
  });

  it('#1868 TC3 gives the held stock of a variant when that variant is asked', async () => {
    const { itemId, variantId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });
    const variantKeyId = await receiveBox({ itemId, toLocationId, boxCode: 'BOX-2', variantId });

    const held = await asUser(database, clerk(), (tx) =>
      readHeldStockOfLot(tx, { branchId: branchId(), itemId, variantId, lotCode: LOT_CODE }),
    );

    expect(held.map(({ stockKeyId }) => stockKeyId)).toEqual([variantKeyId]);
  });

  it('#1868 TC4 gives the stock that the same transaction has just posted', async () => {
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    const commandId = uuidv7();
    let held: readonly HeldStockOfLot[] = [];

    await runTogether(commandId, async (session) => {
      await session.executeNested(receiveStockCommand(factoryAt()), {
        commandId: deriveCommandId(commandId, 'receive'),
        businessDate: DAY,
        sourceDocument: null,
        lines: [boxLine({ itemId, toLocationId, boxCode: 'BOX-1' })],
      });
      held = await readHeldStockOfLot(session.tx, {
        branchId: branchId(),
        itemId,
        variantId: null,
        lotCode: LOT_CODE,
      });
    });

    expect(held).toMatchObject([{ handlingUnitCode: 'BOX-1', onHand: '10.000000' }]);
  });

  it('#1868 TC5 leaves out the stock of another branch', async () => {
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage', 1);
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' }, 1);

    expect(await heldStockOf(itemId)).toEqual([]);
  });

  it('#1868 TC5 leaves out the stock of another tenant', async () => {
    const [, otherTenant] = database.fixture.tenants;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });
    expect(await heldStockOf(itemId)).toHaveLength(1);

    expect(await heldStockOf(itemId, otherTenant.users.corporate)).toEqual([]);
  });
});
