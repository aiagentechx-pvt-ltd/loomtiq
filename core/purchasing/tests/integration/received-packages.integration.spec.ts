import { PermissionCatalogue } from '@loomtiq/auth';
import { receivedPackagesSchema } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readReceivedPackages } from '../../application/read-received-packages';
import { goodsReceiptPackageWeight } from '../../infra/declared-package-schema';
import { permissions, saveExpectedReceiptCommand } from '../../index';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readerFor,
} from './command-fixture';
import { insertGoodsReceipt } from './purchasing-fixtures';
import { placeOrder, type Parties } from './receiving-fixture';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const DECLARED_WEIGHT = { value: '10', unit: 'KGM' };
const reasonList = [
  { code: 'moisture', label: 'Moisture' },
  { code: 'damaged_package', label: 'Damaged package' },
];

/** Rules as the pack states them: the tolerance is the same on both sides. */
const rulesAt = (percent: string) => () => ({
  grossWeightTolerance: { overPercent: percent, underPercent: percent },
  reasons: reasonList,
});

/** One package of 1 EA for each number from 1 to `count`. */
const unitsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    label: `item_a-${index + 1}`,
    typeKey: 'box',
    quantity: { value: '1', unit: 'EA' },
    lotCode: null,
    netWeight: null,
    grossWeight: DECLARED_WEIGHT,
    attributes: [],
  }));

/** A draft goods receipt over an expected receipt of one line declaring `count` packages. */
async function draftWithPackages(count: number): Promise<string> {
  const at = home();
  const [lineId] = await placeOrder(directory, parties);
  if (!lineId) {
    throw new Error('the order needs a line');
  }
  const saved = await executeCommand(
    await callerWith(at.user),
    saveExpectedReceiptCommand(optionsFor(at, directory)),
    {
      commandId: uuidv7(),
      supplierId: parties.supplierId,
      expectedArrivalDate: '2026-12-05',
      expectedReceiptId: null,
      expectedVersion: null,
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      source: null,
      lines: [
        {
          purchaseOrderLineId: lineId,
          quantity: { value: String(count), unit: 'EA' },
          supplierLotCode: null,
          units: unitsOf(count),
        },
      ],
    },
  );
  return asUser(database, at.user, (tx) =>
    insertGoodsReceipt(
      tx,
      { tenant: at.tenant, branchId: at.branch.id },
      { expectedReceiptId: saved.data.expectedReceiptId },
    ),
  );
}

/** Weighings go in through the table: the weighing command is RCV-T05's. */
async function weigh(
  goodsReceiptId: string,
  packageId: string,
  weighing: Partial<typeof goodsReceiptPackageWeight.$inferInsert> = {},
): Promise<string> {
  const at = home();
  const id = uuidv7();
  await asUser(database, at.user, (tx) =>
    tx.insert(goodsReceiptPackageWeight).values({
      tenantId: at.tenant.id,
      branchId: at.branch.id,
      createdBy: at.user.id,
      updatedBy: at.user.id,
      id,
      goodsReceiptId,
      expectedReceiptUnitId: packageId,
      grossWeightValue: '10',
      grossWeightUnit: 'KGM',
      declaredGrossWeightValue: '10',
      declaredGrossWeightUnit: 'KGM',
      overPercent: '2',
      underPercent: '2',
      result: 'within',
      weighedAt: new Date(),
      weighedById: at.user.id,
      weighedByName: 'Sample Clerk',
      ...weighing,
    }),
  );
  return id;
}

const reader = (rules?: ReturnType<typeof rulesAt>) => {
  const base = readerFor(home().user, directory);
  return rules ? { ...base, ports: { ...base.ports, packageWeightRules: rules } } : base;
};

async function packageIdsOf(goodsReceiptId: string): Promise<string[]> {
  const read = await readReceivedPackages(reader(), goodsReceiptId);
  return read.rows.map((row) => row.packageId);
}

describe('packages of a goods receipt', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('RCV-T06 TC1 shows each package with its code, label and latest weighing, and counts the reasons missing', async () => {
    const receiptId = await draftWithPackages(3);
    const [first, second] = await packageIdsOf(receiptId);
    if (!first || !second) {
      throw new Error('the receipt needs three packages');
    }
    await weigh(receiptId, first, {
      grossWeightValue: '10.3',
      result: 'over',
      reasonCode: 'moisture',
    });
    const latest = await weigh(receiptId, first, { grossWeightValue: '10.1' });
    await weigh(receiptId, second, { grossWeightValue: '11', result: 'over' });

    const read = await readReceivedPackages(reader(rulesAt('2')), receiptId);

    expect(receivedPackagesSchema.safeParse(read).success).toBe(true);
    expect(read.rows.map((row) => [row.packageCode, row.label])).toEqual([
      ['PKG-000001', 'item_a-1'],
      ['PKG-000002', 'item_a-2'],
      ['PKG-000003', 'item_a-3'],
    ]);
    expect(read.rows[0]?.declaredGrossWeight).toEqual(DECLARED_WEIGHT);
    expect(read.rows[0]?.weighing).toMatchObject({
      weighingId: latest,
      grossWeight: { value: '10.1', unit: 'KGM' },
      result: 'within',
      reason: null,
    });
    expect(read.rows[1]?.weighing).toMatchObject({ result: 'over', reason: null });
    expect(read.rows[2]?.weighing).toBeNull();
    expect(read.reasonsMissing).toBe(1);
  });

  it('RCV-T06 TC1 labels a reason from the pack, or by its code when the pack no longer lists it', async () => {
    const receiptId = await draftWithPackages(2);
    const [first, second] = await packageIdsOf(receiptId);
    if (!first || !second) {
      throw new Error('the receipt needs two packages');
    }
    await weigh(receiptId, first, { result: 'over', reasonCode: 'moisture' });
    await weigh(receiptId, second, { result: 'under', reasonCode: 'retired_reason' });

    const read = await readReceivedPackages(reader(rulesAt('2')), receiptId);

    expect(read.rows[0]?.weighing?.reason).toEqual({ code: 'moisture', label: 'Moisture' });
    expect(read.rows[1]?.weighing?.reason).toEqual({
      code: 'retired_reason',
      label: 'retired_reason',
    });
    expect(read.reasonsMissing).toBe(0);
  });

  it('RCV-T06 TC2 keeps the tolerance and result a weighing was stored under when the pack changes', async () => {
    const receiptId = await draftWithPackages(1);
    const [only] = await packageIdsOf(receiptId);
    if (!only) {
      throw new Error('the receipt needs a package');
    }
    await weigh(receiptId, only, { grossWeightValue: '10.3', result: 'over' });

    const underTodaysPack = await readReceivedPackages(reader(rulesAt('5')), receiptId);

    expect(underTodaysPack.rows[0]?.weighing).toMatchObject({
      result: 'over',
      difference: { value: '0.3', unit: 'KGM' },
      differencePercent: '3.0',
      tolerance: { overPercent: '2', underPercent: '2' },
    });
  });

  it('RCV-T06 TC3 gives no rows for a receipt with no expected receipt', async () => {
    const at = home();
    const receiptId = await asUser(database, at.user, (tx) =>
      insertGoodsReceipt(tx, { tenant: at.tenant, branchId: at.branch.id }),
    );

    const read = await readReceivedPackages(reader(), receiptId);

    expect(read).toEqual({ goodsReceiptId: receiptId, rows: [], reasonsMissing: 0 });
  });

  it('RCV-T06 TC3 does not find the receipt of another tenant or branch', async () => {
    const receiptId = await draftWithPackages(1);
    const otherBranch = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1];
    if (!otherBranch || !otherTenant) {
      throw new Error('the fixture needs a second branch user and a second tenant');
    }
    for (const outsider of [otherBranch, otherTenant.users.corporate]) {
      await expect(
        readReceivedPackages(readerFor(outsider, directory), receiptId),
      ).rejects.toMatchObject({ code: 'WRITE-002', status: 404 });
    }
  });

  it('RCV-T06 TC5 reads three weighed packages in as many statements as one', async () => {
    const single = await draftWithPackages(1);
    const three = await draftWithPackages(3);
    for (const packageId of await packageIdsOf(three)) {
      await weigh(three, packageId);
      await weigh(three, packageId);
    }
    const [singleId] = await packageIdsOf(single);
    if (!singleId) {
      throw new Error('the receipt needs a package');
    }
    await weigh(single, singleId);

    const statementsFor = (id: string) =>
      selectsRunBy((db) => readReceivedPackages({ ...reader(rulesAt('2')), db }, id));

    expect(await statementsFor(three)).toBe(await statementsFor(single));
  });

  it('#966 TC2 says per package whether its item is kept in handling units, in one policy read, and assumes yes without the port', async () => {
    const receiptId = await draftWithPackages(2);
    const asked: (readonly string[])[] = [];
    const base = reader();
    const keepingNothing = {
      ...base,
      ports: {
        ...base.ports,
        itemsKeptInUnits: (_tx: AppDatabase, itemIds: readonly string[]) => {
          asked.push(itemIds);
          return Promise.resolve(new Map(itemIds.map((itemId) => [itemId, false])));
        },
      },
    };

    const told = await readReceivedPackages(keepingNothing, receiptId);
    const silent = await readReceivedPackages(base, receiptId);

    expect(told.rows.map((row) => row.keptInUnits)).toEqual([false, false]);
    expect(asked).toEqual([[parties.itemId]]);
    expect(silent.rows.map((row) => row.keptInUnits)).toEqual([true, true]);
  });
});
