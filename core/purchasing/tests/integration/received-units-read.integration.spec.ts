import { goodsReceiptDetailSchema, receivedUnitsSchema } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { readReceivedUnits } from '../../application/read-received-units';
import {
  insertPallet,
  insertPalletClosure,
  insertReceivedUnit,
  type NewReceivedUnitAttribute,
} from '../../infra/received-unit-repository';
import { createSeries, database, Directory, home, readerFor } from './command-fixture';
import {
  insertDeclaredPackage,
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
  writerAt,
} from './purchasing-fixtures';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const SHADE: NewReceivedUnitAttribute = {
  attributeCode: 'shade',
  valueText: 'A12',
  valueDecimal: null,
  valueUnit: null,
  valueDate: null,
  valueBool: null,
};
const WIDTH: NewReceivedUnitAttribute = {
  attributeCode: 'width',
  valueText: null,
  valueDecimal: '1.5',
  valueUnit: 'MTR',
  valueDate: null,
  valueBool: null,
};

function writer() {
  return writerAt(home().tenant, 0);
}

/** The n-th minute of the receiving morning, so received and opened order is known. */
function minute(index: number): Date {
  return new Date(Date.UTC(2026, 11, 21, 9, index));
}

function stampAt(index: number) {
  return {
    tenantId: home().tenant.id,
    actorId: home().user.id,
    at: minute(index),
    version: 1,
  };
}

const clerk = () => ({ id: home().user.id, name: 'Sample Clerk' });

interface Chain {
  orderLineId: string;
  receiptId: string;
}

interface Seeded {
  chain: Chain;
  packageIds: string[];
}

/** A draft goods receipt with one line, over an expected receipt of the same order line, named by the directory. */
async function insertChain(
  tx: AppDatabase,
): Promise<Chain & { expectedReceiptId: string; expectedLineId: string }> {
  const orderId = await insertOrder(tx, writer(), { supplierId: parties.supplierId });
  const orderLineId = await insertOrderLine(tx, writer(), {
    purchaseOrderId: orderId,
    itemId: parties.itemId,
  });
  const expectedReceiptId = await insertExpectedReceipt(tx, writer(), {
    supplierId: parties.supplierId,
  });
  const expectedLineId = await insertExpectedLine(tx, writer(), {
    expectedReceiptId,
    purchaseOrderLineId: orderLineId,
  });
  const receiptId = await insertGoodsReceipt(tx, writer(), {
    expectedReceiptId,
    supplierId: parties.supplierId,
  });
  await insertGoodsReceiptLine(tx, writer(), {
    goodsReceiptId: receiptId,
    purchaseOrderLineId: orderLineId,
    toLocationId: parties.locationId,
  });
  return { orderLineId, receiptId, expectedReceiptId, expectedLineId };
}

/** A draft goods receipt with one line over an expected receipt declaring `count` packages. */
async function seedReceipt(tx: AppDatabase, count: number): Promise<Seeded> {
  const chain = await insertChain(tx);
  const packageIds: string[] = [];
  for (let index = 0; index < count; index += 1) {
    packageIds.push(
      await insertDeclaredPackage(tx, writer(), {
        expectedReceiptId: chain.expectedReceiptId,
        expectedReceiptLineId: chain.expectedLineId,
        label: `roll-${index + 1}`,
      }),
    );
  }
  return { chain, packageIds };
}

function openPallet(
  tx: AppDatabase,
  { goodsReceiptId, code, index }: { goodsReceiptId: string; code: string; index: number },
) {
  return insertPallet(tx, {
    goodsReceipt: { id: goodsReceiptId, branchId: writer().branchId },
    code,
    typeKey: 'wooden',
    by: clerk(),
    stamp: stampAt(index),
  });
}

function receive(
  tx: AppDatabase,
  where: {
    goodsReceiptId: string;
    palletId: string;
    packageId: string;
    code: string;
    index: number;
    attributes?: readonly NewReceivedUnitAttribute[];
  },
) {
  return insertReceivedUnit(tx, {
    goodsReceipt: { id: where.goodsReceiptId, branchId: writer().branchId },
    expectedReceiptUnitId: where.packageId,
    goodsReceiptPalletId: where.palletId,
    code: where.code,
    typeKey: 'roll',
    quantity: { value: '12.5', unit: 'MTR' },
    attributes: where.attributes ?? [],
    by: clerk(),
    stamp: stampAt(where.index),
  });
}

/** Three units on two pallets: the first pallet holds two and is closed. */
async function seedThreeUnits(): Promise<Seeded> {
  return asUser(database, home().user, async (tx) => {
    const { chain, packageIds } = await seedReceipt(tx, 3);
    const goodsReceiptId = chain.receiptId;
    const first = await openPallet(tx, { goodsReceiptId, code: 'PAL-1', index: 1 });
    const second = await openPallet(tx, { goodsReceiptId, code: 'PAL-2', index: 2 });
    const [one, two, three] = packageIds;
    if (!one || !two || !three) {
      throw new Error('the receipt needs three packages');
    }
    await receive(tx, {
      goodsReceiptId,
      palletId: first,
      packageId: one,
      code: 'RU-1',
      index: 3,
      attributes: [SHADE, WIDTH],
    });
    await receive(tx, { goodsReceiptId, palletId: first, packageId: two, code: 'RU-2', index: 4 });
    await receive(tx, {
      goodsReceiptId,
      palletId: second,
      packageId: three,
      code: 'RU-3',
      index: 5,
    });
    await insertPalletClosure(tx, {
      pallet: { id: first, branchId: writer().branchId },
      by: clerk(),
      stamp: stampAt(6),
    });
    return { chain, packageIds };
  });
}

const reader = () => readerFor(home().user, directory);

describe('received units of a goods receipt', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('PUR-FA05 TC1 reads the units in received order with their pallets, counts and closure', async () => {
    const { chain, packageIds } = await seedThreeUnits();

    const read = await readReceivedUnits(reader(), chain.receiptId);

    expect(receivedUnitsSchema.safeParse(read).success).toBe(true);
    expect(read.units.map((unit) => [unit.code, unit.palletCode, unit.packageId])).toEqual([
      ['RU-1', 'PAL-1', packageIds[0]],
      ['RU-2', 'PAL-1', packageIds[1]],
      ['RU-3', 'PAL-2', packageIds[2]],
    ]);
    expect(read.units[0]).toMatchObject({
      quantity: { value: '12.5', unit: 'MTR' },
      receivedAt: minute(3).toISOString(),
      receivedBy: { id: home().user.id, name: 'Sample Clerk' },
      attributes: [
        { code: 'shade', value: 'A12', source: 'measured' },
        { code: 'width', value: '1.5', unit: 'MTR', source: 'measured' },
      ],
    });
    expect(read.pallets.map((pallet) => [pallet.code, pallet.unitCount])).toEqual([
      ['PAL-1', 2],
      ['PAL-2', 1],
    ]);
    expect(read.pallets[0]).toMatchObject({
      closedAt: minute(6).toISOString(),
      closedBy: { id: home().user.id, name: 'Sample Clerk' },
    });
    expect(read.pallets[1]).toMatchObject({ closedAt: null, closedBy: null });
  });

  it('PUR-FA05 TC2 shows each line its units with their pallet and the package each matches', async () => {
    const { chain, packageIds } = await seedThreeUnits();

    const detail = await readGoodsReceipt(reader(), chain.receiptId);

    expect(goodsReceiptDetailSchema.safeParse(detail).success).toBe(true);
    const [line] = detail.lines;
    expect(line?.units.map((unit) => unit.code)).toEqual(['RU-1', 'RU-2', 'RU-3']);
    expect(line?.units.map((unit) => unit.matchesDeclaredUnitId)).toEqual(packageIds);
    expect(line?.units.map((unit) => unit.pallet)).toEqual([
      { code: 'PAL-1', typeKey: 'wooden' },
      { code: 'PAL-1', typeKey: 'wooden' },
      { code: 'PAL-2', typeKey: 'wooden' },
    ]);
  });

  it('PUR-FA05 TC2 puts a unit under the first line when two lines share its order line', async () => {
    const { chain } = await seedThreeUnits();
    await asUser(database, home().user, (tx) =>
      insertGoodsReceiptLine(tx, writer(), {
        goodsReceiptId: chain.receiptId,
        purchaseOrderLineId: chain.orderLineId,
        lineNumber: 2,
        toLocationId: parties.locationId,
      }),
    );

    const detail = await readGoodsReceipt(reader(), chain.receiptId);

    expect(detail.lines.map((line) => line.units.length)).toEqual([3, 0]);
  });

  it('PUR-FA05 TC3 does not find the receipt of another tenant or branch', async () => {
    const { chain } = await seedThreeUnits();
    const otherBranch = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1];
    if (!otherBranch || !otherTenant) {
      throw new Error('the fixture needs a second branch user and a second tenant');
    }
    for (const outsider of [otherBranch, otherTenant.users.corporate]) {
      await expect(
        readReceivedUnits(readerFor(outsider, directory), chain.receiptId),
      ).rejects.toMatchObject({ code: 'WRITE-002', status: 404 });
    }
  });

  it('PUR-FA05 TC4 gives empty lists for a receipt with no units', async () => {
    const chain = await asUser(database, home().user, (tx) => insertChain(tx));

    const read = await readReceivedUnits(reader(), chain.receiptId);
    const detail = await readGoodsReceipt(reader(), chain.receiptId);

    expect(read).toEqual({ goodsReceiptId: chain.receiptId, units: [], pallets: [] });
    expect(detail.lines.map((line) => line.units)).toEqual([[]]);
  });

  it('PUR-FA05 TC5 reads three units in as many statements as one', async () => {
    const single = await asUser(database, home().user, async (tx) => {
      const { chain, packageIds } = await seedReceipt(tx, 1);
      const palletId = await openPallet(tx, {
        goodsReceiptId: chain.receiptId,
        code: 'PAL-S',
        index: 1,
      });
      await receive(tx, {
        goodsReceiptId: chain.receiptId,
        palletId,
        packageId: packageIds[0] ?? uuidv7(),
        code: 'RU-S',
        index: 2,
        attributes: [SHADE],
      });
      return chain.receiptId;
    });
    const three = (await seedThreeUnits()).chain.receiptId;

    const unitsStatements = (id: string) =>
      selectsRunBy((db) => readReceivedUnits({ ...reader(), db }, id));
    const detailStatements = (id: string) =>
      selectsRunBy((db) => readGoodsReceipt({ ...reader(), db }, id));

    expect(await unitsStatements(three)).toBe(await unitsStatements(single));
    expect(await detailStatements(three)).toBe(await detailStatements(single));
  });
});
