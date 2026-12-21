import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { recordReceivedUnitCommand } from '../../index';
import { goodsReceiptPallet, goodsReceiptReceivedUnit } from '../../infra/received-unit-schema';
import {
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  readAs,
} from './command-fixture';
import {
  insertDeclaredPackage,
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertOrder,
  insertOrderLine,
  writerAt,
} from './purchasing-fixtures';

const directory = new Directory();
const KEPT_CODE = 'ITEM-KEPT';
const LOOSE_CODE = 'ITEM-LOOSE';

interface Scene {
  goodsReceiptId: string;
  keptPackageId: string;
  loosePackageId: string;
  keptItemId: string;
  looseItemId: string;
}

/** One delivery with a package of an item kept in handling units and a package of one that is not. */
async function setUpScene(): Promise<Scene> {
  const writer = writerAt(home().tenant, 0);
  const keptItemId = directory.add(KEPT_CODE);
  const looseItemId = directory.add(LOOSE_CODE);
  return readAs(home().user, async (tx) => {
    const orderId = await insertOrder(tx, writer);
    const expectedReceiptId = await insertExpectedReceipt(tx, writer);
    const goodsReceiptId = await insertGoodsReceipt(tx, writer, { expectedReceiptId });
    const declare = async (itemId: string, lineNumber: number, label: string) => {
      const orderLineId = await insertOrderLine(tx, writer, {
        purchaseOrderId: orderId,
        lineNumber,
        itemId,
      });
      const expectedReceiptLineId = await insertExpectedLine(tx, writer, {
        expectedReceiptId,
        purchaseOrderLineId: orderLineId,
      });
      return insertDeclaredPackage(tx, writer, {
        expectedReceiptId,
        expectedReceiptLineId,
        label,
        packageCode: `PKG-${label}`,
      });
    };
    return {
      goodsReceiptId,
      keptPackageId: await declare(keptItemId, 1, 'KEPT-1'),
      loosePackageId: await declare(looseItemId, 2, 'LOOSE-1'),
      keptItemId,
      looseItemId,
    };
  });
}

/** A host that tells which items are kept in handling units; `keptItemIds` counts the asks. */
function trackingPort(kept: ReadonlySet<string>) {
  const asked: (readonly string[])[] = [];
  const itemsKeptInUnits = (_tx: AppDatabase, itemIds: readonly string[]) => {
    asked.push(itemIds);
    return Promise.resolve(new Map(itemIds.map((itemId) => [itemId, kept.has(itemId)])));
  };
  return { itemsKeptInUnits, asked };
}

async function scan(
  scene: Scene,
  packageId: string,
  port?: Pick<ReturnType<typeof trackingPort>, 'itemsKeptInUnits'>,
) {
  const at = home();
  const options = optionsFor(at, directory);
  const withPort = { ...options, ports: { ...options.ports, ...port } };
  return executeCommand(await callerWith(at.user), recordReceivedUnitCommand(withPort), {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId: scene.goodsReceiptId,
    packageId,
    attributes: [],
    pallet: { code: 'PAL-1', typeKey: 'pallet' },
  });
}

async function storedCounts(goodsReceiptId: string) {
  return readAs(home().user, async (tx) => ({
    units: (
      await tx
        .select({ id: goodsReceiptReceivedUnit.id })
        .from(goodsReceiptReceivedUnit)
        .where(eq(goodsReceiptReceivedUnit.goodsReceiptId, goodsReceiptId))
    ).length,
    pallets: (
      await tx
        .select({ id: goodsReceiptPallet.id })
        .from(goodsReceiptPallet)
        .where(eq(goodsReceiptPallet.goodsReceiptId, goodsReceiptId))
    ).length,
  }));
}

describe('purchasing received unit of an item that is not kept in handling units', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#966 TC1 refuses the scan of a package of an item not kept in handling units, names the item and stores nothing', async () => {
    const scene = await setUpScene();
    const port = trackingPort(new Set([scene.keptItemId]));

    await expect(scan(scene, scene.loosePackageId, port)).rejects.toMatchObject({
      refusalCode: 'item_not_kept_in_units',
      fields: [{ field: 'packageId', message: expect.stringContaining(LOOSE_CODE) }],
    });

    expect(await storedCounts(scene.goodsReceiptId)).toEqual({ units: 0, pallets: 0 });
    expect(port.asked).toEqual([[scene.looseItemId]]);
  });

  it('#966 TC2 records the scan of a package of an item kept in handling units with one policy read, beside a refused one', async () => {
    const scene = await setUpScene();
    const port = trackingPort(new Set([scene.keptItemId]));

    const recorded = await scan(scene, scene.keptPackageId, port);

    expect(recorded.data).toMatchObject({ packageId: scene.keptPackageId });
    expect(port.asked).toEqual([[scene.keptItemId]]);
    expect(await auditedValues(home().user, recorded.data.unitId, 'code')).toEqual([`PKG-KEPT-1`]);
    await expect(scan(scene, scene.loosePackageId, port)).rejects.toMatchObject({
      refusalCode: 'item_not_kept_in_units',
    });
    expect(await storedCounts(scene.goodsReceiptId)).toEqual({ units: 1, pallets: 1 });
  });

  it('#966 TC2 does not check a host that gives no such port', async () => {
    const scene = await setUpScene();

    const recorded = await scan(scene, scene.loosePackageId);

    expect(recorded.data).toMatchObject({ packageId: scene.loosePackageId });
  });
});
