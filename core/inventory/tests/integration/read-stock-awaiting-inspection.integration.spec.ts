import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { deriveCommandId } from '@loomtiq/write';
import {
  applyItemChange,
  changeStatusCommand,
  readItemsToInspect,
  readStockAwaitingInspection,
  receiveStockCommand,
  scrapCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
  unpackCommand,
  type StockAwaitingInspection,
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
  const addVariant = async (code: string) => {
    const added = sampleVariant(item.id, { code });
    await asUser(database, clerk(), (tx) =>
      applyItemChange({ tx, tenantId: clerk().tenantId, change: { item, variant: added } }),
    );
    return added.id;
  };
  return { itemId: item.id, variantId: variant.id, baseUnitId: item.baseUnitId, addVariant };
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

type WantedLots = Parameters<typeof readStockAwaitingInspection>[1]['lots'];

const awaitingStockOfLots = (lots: WantedLots, user: SeededUser = clerk()) =>
  asUser(database, user, (tx) => readStockAwaitingInspection(tx, { branchId: branchId(), lots }));

const awaitingStockOfLot = (itemId: string, user?: SeededUser) =>
  awaitingStockOfLots([{ itemId, variantId: null, lotCode: LOT_CODE }], user);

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

    const awaiting = await awaitingStockOfLot(itemId);

    expect(awaiting).toHaveLength(2);
    const lot = { itemId, variantId: null, lotCode: LOT_CODE, baseUnitId };
    expect(awaiting).toEqual(
      expect.arrayContaining([
        { ...lot, stockKeyId: boxedKeyId, handlingUnitCode: 'BOX-1', onHand: '7.000000' },
        {
          ...lot,
          stockKeyId: unpacked.lines[0]?.toStockKeyId,
          handlingUnitCode: null,
          onHand: '3.000000',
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

    const awaiting = await awaitingStockOfLot(itemId);

    expect(awaiting.map(({ stockKeyId }) => stockKeyId)).toEqual([heldKeyId]);
  });

  it('#1868 TC3, #1873 TC3 tells the variants of an item that share a lot code apart', async () => {
    const { itemId, variantId, addVariant } = await lotItem();
    const otherVariantId = await addVariant('other');
    const toLocationId = await seedLocation('storage');
    const lot = { itemId, lotCode: LOT_CODE };
    const plainKeyId = await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });
    const variantKeyId = await receiveBox({ itemId, toLocationId, boxCode: 'BOX-2', variantId });
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-3', variantId: otherVariantId });

    const awaitingOne = await awaitingStockOfLots([{ ...lot, variantId }]);
    const awaitingTwo = await awaitingStockOfLots([
      { ...lot, variantId: null },
      { ...lot, variantId },
    ]);

    expect(awaitingOne.map(({ stockKeyId }) => stockKeyId)).toEqual([variantKeyId]);
    expect(awaitingTwo.map(({ stockKeyId }) => stockKeyId)).toEqual([plainKeyId, variantKeyId]);
  });

  it('#1868 TC4 gives the stock that the same transaction has just posted', async () => {
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    const commandId = uuidv7();
    let awaiting: readonly StockAwaitingInspection[] = [];

    await runTogether(commandId, async (session) => {
      await session.executeNested(receiveStockCommand(factoryAt()), {
        commandId: deriveCommandId(commandId, 'receive'),
        businessDate: DAY,
        sourceDocument: null,
        lines: [boxLine({ itemId, toLocationId, boxCode: 'BOX-1' })],
      });
      awaiting = await readStockAwaitingInspection(session.tx, {
        branchId: branchId(),
        lots: [{ itemId, variantId: null, lotCode: LOT_CODE }],
      });
    });

    expect(awaiting).toMatchObject([{ handlingUnitCode: 'BOX-1', onHand: '10.000000' }]);
  });

  it('#1868 TC5 leaves out the stock of another branch', async () => {
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage', 1);
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' }, 1);

    expect(await awaitingStockOfLot(itemId)).toEqual([]);
  });

  it('#1868 TC5 leaves out the stock of another tenant', async () => {
    const [, otherTenant] = database.fixture.tenants;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });
    expect(await awaitingStockOfLot(itemId)).toHaveLength(1);

    expect(await awaitingStockOfLot(itemId, otherTenant.users.corporate)).toEqual([]);
  });

  it('#1873 TC1 gives the stock of several lots in one call, each with its own item, variant and lot code', async () => {
    const first = await lotItem();
    const second = await lotItem();
    const toLocationId = await seedLocation('storage');
    const firstLot = { itemId: first.itemId, variantId: null, lotCode: LOT_CODE };
    const secondLot = { itemId: second.itemId, variantId: second.variantId, lotCode: 'LOT-2' };
    const firstKeyId = await receiveBox({
      itemId: first.itemId,
      toLocationId,
      boxCode: 'BOX-1',
    });
    const secondKeyId = await receiveBox({ ...secondLot, toLocationId, boxCode: 'BOX-2' });

    const awaiting = await awaitingStockOfLots([firstLot, secondLot]);

    expect(awaiting).toHaveLength(2);
    expect(awaiting).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ...firstLot, stockKeyId: firstKeyId }),
        expect.objectContaining({ ...secondLot, stockKeyId: secondKeyId }),
      ]),
    );
  });

  it('#1873 TC2 leaves out stock that is held for another reason', async () => {
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    const awaitingKeyId = await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });
    const claimedKeyId = await receiveBox({
      itemId,
      toLocationId,
      boxCode: 'BOX-2',
      holdForInspection: false,
    });
    await runCommand(changeStatusCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: DAY,
      reasonCode: 'claim',
      lines: [
        {
          stockKeyId: claimedKeyId,
          quantity: nar('10'),
          toStatus: 'quality_hold',
          toStatusReason: 'claim',
        },
      ],
    });

    const awaiting = await awaitingStockOfLot(itemId);

    expect(awaiting.map(({ stockKeyId }) => stockKeyId)).toEqual([awaitingKeyId]);
  });

  it('#1873 TC4 gives nothing for no lots and for a lot that is not stored', async () => {
    const { itemId } = await lotItem();
    const toLocationId = await seedLocation('storage');
    await receiveBox({ itemId, toLocationId, boxCode: 'BOX-1' });

    expect(await awaitingStockOfLots([])).toEqual([]);
    expect(await awaitingStockOfLots([{ itemId, variantId: null, lotCode: 'LOT-2' }])).toEqual([]);
  });
});
