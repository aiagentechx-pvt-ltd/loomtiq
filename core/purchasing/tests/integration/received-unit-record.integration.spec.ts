import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand, WriteErrorCode } from '@loomtiq/write';
import { recordReceivedUnitCommand, saveGoodsReceiptDraftCommand } from '../../index';
import { goodsReceipt } from '../../infra/schema';
import {
  goodsReceiptPallet,
  goodsReceiptPalletClosure,
  goodsReceiptReceivedUnit,
  goodsReceiptReceivedUnitAttribute,
} from '../../infra/received-unit-schema';
import { insertPallet, insertReceivedUnit } from '../../infra/received-unit-repository';
import { lockGoodsReceipt } from '../../infra/unloading-repository';
import {
  ALL_KEYS,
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
import { declaredPackageIds, submitWithPackages } from './package-weight-fixture';
import {
  insertDeclaredAttribute,
  insertDeclaredPackage,
  insertDocumentChain,
  insertGoodsReceipt,
  writerAt,
} from './purchasing-fixtures';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const PALLET = { code: 'PAL-1', typeKey: 'pallet' };
const LOCK_WAIT_MS = 300;
const RECEIPT_UNIT_LIMIT = 500;
const SUPPLIER_ATTRIBUTES_BESIDE_ONE_SCAN = 49;
const DECLARED_PACKAGES_BESIDE_ONE_SCAN = 50;

const length = { code: 'actual_length', value: '24.5', unit: 'MTR', source: 'measured' };
const dyedOn = { code: 'dyed_on', value: '2026-11-30', source: 'measured' };

interface Scene {
  expectedReceiptId: string;
  expectedLineId: string;
  goodsReceiptId: string;
  rollId: string;
  rollCode: string;
  cartonId: string;
  cartonCode: string;
  otherReceiptPackageId: string;
  confirmedReceiptId: string;
  discardedReceiptId: string;
}

/** A draft receipt with a roll and a carton declared on its expected receipt, a package of another expected receipt, and a confirmed and a discarded receipt. */
async function setUpScene(): Promise<Scene> {
  const writer = writerAt(home().tenant, 0);
  return readAs(home().user, async (tx) => {
    const chain = await insertDocumentChain(tx, writer);
    const onReceipt = { expectedReceiptId: chain.expectedReceiptId };
    const parent = { ...onReceipt, expectedReceiptLineId: chain.expectedLineId };
    const rollId = await insertDeclaredPackage(tx, writer, {
      ...parent,
      label: 'ROLL-1',
      packageCode: 'PKG-000001',
      typeKey: 'roll',
      quantityValue: '25',
      quantityUnit: 'MTR',
    });
    const cartonId = await insertDeclaredPackage(tx, writer, {
      ...parent,
      label: 'CARTON-1',
      packageCode: 'PKG-000002',
      typeKey: 'carton',
      quantityValue: '12',
      quantityUnit: 'EA',
    });
    const other = await insertDocumentChain(tx, writer);
    const otherReceiptPackageId = await insertDeclaredPackage(tx, writer, {
      expectedReceiptId: other.expectedReceiptId,
      expectedReceiptLineId: other.expectedLineId,
      label: 'ROLL-9',
      packageCode: 'PKG-000009',
    });
    return {
      expectedReceiptId: chain.expectedReceiptId,
      expectedLineId: chain.expectedLineId,
      goodsReceiptId: chain.receiptId,
      rollId,
      rollCode: 'PKG-000001',
      cartonId,
      cartonCode: 'PKG-000002',
      otherReceiptPackageId,
      confirmedReceiptId: await insertGoodsReceipt(tx, writer, {
        ...onReceipt,
        status: 'confirmed',
        number: 'GRN-00099',
      }),
      discardedReceiptId: await insertGoodsReceipt(tx, writer, {
        ...onReceipt,
        status: 'discarded',
      }),
    };
  });
}

interface ScanBody {
  goodsReceiptId: string;
  packageId: string;
  attributes?: readonly object[];
  pallet?: { code: string; typeKey: string };
  commandId?: string;
}

function scanBody(body: ScanBody) {
  return {
    commandId: body.commandId ?? uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId: body.goodsReceiptId,
    packageId: body.packageId,
    attributes: body.attributes ?? [],
    pallet: body.pallet ?? PALLET,
  };
}

async function scan(body: ScanBody, granted: readonly string[] = ALL_KEYS) {
  const at = home();
  return executeCommand(
    await callerWith(at.user, granted),
    recordReceivedUnitCommand(optionsFor(at, directory, { granted })),
    scanBody(body),
  );
}

function storedUnits(goodsReceiptId: string) {
  return readAs(home().user, (tx) =>
    tx
      .select()
      .from(goodsReceiptReceivedUnit)
      .where(eq(goodsReceiptReceivedUnit.goodsReceiptId, goodsReceiptId))
      .orderBy(asc(goodsReceiptReceivedUnit.id)),
  );
}

function storedPallets(goodsReceiptId: string) {
  return readAs(home().user, (tx) =>
    tx
      .select()
      .from(goodsReceiptPallet)
      .where(eq(goodsReceiptPallet.goodsReceiptId, goodsReceiptId))
      .orderBy(asc(goodsReceiptPallet.id)),
  );
}

function storedAttributes(unitId: string) {
  return readAs(home().user, (tx) =>
    tx
      .select()
      .from(goodsReceiptReceivedUnitAttribute)
      .where(eq(goodsReceiptReceivedUnitAttribute.goodsReceiptReceivedUnitId, unitId))
      .orderBy(asc(goodsReceiptReceivedUnitAttribute.attributeCode)),
  );
}

async function versionOf(goodsReceiptId: string): Promise<number | undefined> {
  const [row] = await readAs(home().user, (tx) =>
    tx
      .select({ version: goodsReceipt.version })
      .from(goodsReceipt)
      .where(eq(goodsReceipt.id, goodsReceiptId)),
  );
  return row?.version;
}

/** Closes a pallet the way the close command will: one closure row. */
async function closePallet(palletId: string): Promise<void> {
  const at = home();
  await asUser(database, at.user, (tx) =>
    tx.insert(goodsReceiptPalletClosure).values({
      tenantId: at.tenant.id,
      branchId: at.branch.id,
      createdBy: at.user.id,
      updatedBy: at.user.id,
      id: uuidv7(),
      goodsReceiptPalletId: palletId,
      closedAt: new Date(),
      closedById: at.user.id,
      closedByName: 'Sample Clerk',
    }),
  );
}

/** Marks a receipt confirmed with a number, or discarded, the way the existing specs seed a status. */
async function setReceiptStatus(
  goodsReceiptId: string,
  change: { status: 'confirmed'; number: string } | { status: 'discarded' },
): Promise<void> {
  await readAs(home().user, (tx) =>
    tx.update(goodsReceipt).set(change).where(eq(goodsReceipt.id, goodsReceiptId)),
  );
}

/** Another draft receipt on the same expected receipt. */
async function openAnotherDraft(scene: Scene): Promise<string> {
  return readAs(home().user, (tx) =>
    insertGoodsReceipt(tx, writerAt(home().tenant, 0), {
      expectedReceiptId: scene.expectedReceiptId,
    }),
  );
}

/** Seeds units through the repository, one declared package each, on one pallet of the receipt. */
async function seedUnits(scene: Scene, total: number): Promise<void> {
  const at = home();
  const writer = writerAt(at.tenant, 0);
  const stamp = { tenantId: at.tenant.id, actorId: at.user.id, at: new Date(), version: 1 };
  const by = { id: at.user.id, name: 'Sample Clerk' };
  await readAs(at.user, async (tx) => {
    const goodsReceiptRef = { id: scene.goodsReceiptId, branchId: at.branch.id };
    const palletId = await insertPallet(tx, {
      goodsReceipt: goodsReceiptRef,
      code: 'PAL-SEED',
      typeKey: PALLET.typeKey,
      by,
      stamp,
    });
    for (let position = 0; position < total; position += 1) {
      const packageId = await insertDeclaredPackage(tx, writer, {
        expectedReceiptId: scene.expectedReceiptId,
        expectedReceiptLineId: scene.expectedLineId,
        typeKey: 'box',
        quantityUnit: 'EA',
      });
      await insertReceivedUnit(tx, {
        goodsReceipt: goodsReceiptRef,
        expectedReceiptUnitId: packageId,
        goodsReceiptPalletId: palletId,
        code: `SEED-${position}`,
        typeKey: 'box',
        quantity: { value: '1', unit: 'EA' },
        attributes: [],
        by,
        stamp,
      });
    }
  });
}

describe('purchasing received unit', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('PUR-FA03 TC1 stores the unit with the declared code, type and quantity and its measured values, opens the pallet, audits both and leaves the version', async () => {
    const scene = await setUpScene();
    const { goodsReceiptId, rollId, rollCode } = scene;
    const versionBefore = await versionOf(goodsReceiptId);

    const recorded = await scan({
      goodsReceiptId,
      packageId: rollId,
      attributes: [length, dyedOn],
    });

    expect(recorded.data).toMatchObject({
      goodsReceiptId,
      packageId: rollId,
      code: rollCode,
      pallet: { ...PALLET, unitCount: 1 },
    });
    const [unit] = await storedUnits(goodsReceiptId);
    expect(unit).toMatchObject({
      id: recorded.data.unitId,
      expectedReceiptUnitId: rollId,
      code: rollCode,
      typeKey: 'roll',
      quantityValue: '25.000000',
      quantityUnit: 'MTR',
      receivedById: home().user.id,
    });
    expect(await storedAttributes(recorded.data.unitId)).toMatchObject([
      { attributeCode: 'actual_length', valueDecimal: '24.500000', valueUnit: 'MTR' },
      { attributeCode: 'dyed_on', valueDate: '2026-11-30', valueUnit: null },
    ]);
    const [pallet] = await storedPallets(goodsReceiptId);
    expect(pallet).toMatchObject({ code: PALLET.code, typeKey: PALLET.typeKey });
    expect(unit?.goodsReceiptPalletId).toBe(pallet?.id);
    expect(await auditedValues(home().user, recorded.data.unitId, 'code')).toEqual([rollCode]);
    expect(await auditedValues(home().user, pallet?.id ?? '', 'code')).toEqual([PALLET.code]);
    expect(await auditedValues(home().user, recorded.data.unitId, 'measured_attributes')).toEqual([
      'actual_length=24.5, dyed_on=2026-11-30',
    ]);
    expect(await versionOf(goodsReceiptId)).toBe(versionBefore);
  });

  it('PUR-FA03 TC1 counts a second unit on the same pallet without opening it again', async () => {
    const { goodsReceiptId, rollId, cartonId } = await setUpScene();
    await scan({ goodsReceiptId, packageId: rollId });

    const second = await scan({ goodsReceiptId, packageId: cartonId });

    expect(second.data.pallet.unitCount).toBe(2);
    const [pallet] = await storedPallets(goodsReceiptId);
    expect(await storedPallets(goodsReceiptId)).toHaveLength(1);
    expect(await auditedValues(home().user, pallet?.id ?? '', 'code')).toEqual([PALLET.code]);
  });

  it('PUR-FA03 TC1 accepts a scan that leaves out the values the supplier declared', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();

    const recorded = await scan({ goodsReceiptId, packageId: rollId, attributes: [] });

    expect(await storedAttributes(recorded.data.unitId)).toHaveLength(0);
  });

  it('PUR-FA03 TC2 lets the clerk save the draft with the version read after a unit was scanned', async () => {
    const lineIds = await placeOrder(directory, parties);
    const expectedReceiptId = await submitWithPackages(directory, parties, lineIds);
    const at = home();
    const caller = await callerWith(at.user);
    const options = optionsFor(at, directory);
    const base = draftBody(parties, lineIds, { expectedReceiptId });
    const saved = await executeCommand(caller, saveGoodsReceiptDraftCommand(options), base);
    const { goodsReceiptId } = saved.data;
    const [packageId] = await declaredPackageIds();
    await scan({ goodsReceiptId, packageId: packageId ?? '' });
    const damaged = {
      kind: 'damaged',
      quantity: { value: '2', unit: 'EA' },
      reasonCode: 'broken',
      disposition: 'return',
      note: null,
      photoFileIds: [],
    };

    const changed = await executeCommand(caller, saveGoodsReceiptDraftCommand(options), {
      ...base,
      commandId: uuidv7(),
      goodsReceiptId,
      expectedVersion: saved.data.version,
      lines: [{ ...base.lines[0], discrepancies: [damaged] }, base.lines[1]],
    });

    expect(changed.data.version).toBe(saved.data.version + 1);
    expect(await storedUnits(goodsReceiptId)).toHaveLength(1);
  });

  it('PUR-FA03 TC3 refuses a package already received naming its pallet, replays the same command and refuses the same id with another payload', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();
    const commandId = uuidv7();
    const body = { goodsReceiptId, packageId: rollId, commandId };
    const first = await scan(body);

    await expect(scan({ goodsReceiptId, packageId: rollId })).rejects.toMatchObject({
      refusalCode: 'package_already_received',
      fields: [{ message: expect.stringContaining(PALLET.code) }],
    });
    expect((await scan(body)).data).toEqual(first.data);
    await expect(
      scan({ ...body, pallet: { code: 'PAL-2', typeKey: 'pallet' } }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(1);
  });

  it('PUR-FA03 TC3 #2097 TC1 refuses a package a confirmed part of the same expected receipt already received, naming it, its pallet and number', async () => {
    const scene = await setUpScene();
    await scan({ goodsReceiptId: scene.goodsReceiptId, packageId: scene.rollId });
    await setReceiptStatus(scene.goodsReceiptId, { status: 'confirmed', number: 'GRN-00001' });
    const secondReceiptId = await openAnotherDraft(scene);

    await expect(
      scan({ goodsReceiptId: secondReceiptId, packageId: scene.rollId }),
    ).rejects.toMatchObject({
      refusalCode: 'package_already_received',
      fields: [
        {
          field: 'packageId',
          message: expect.stringMatching(new RegExp(`ROLL-1.*${PALLET.code}.*GRN-00001`)),
        },
      ],
    });
    expect(await storedUnits(secondReceiptId)).toHaveLength(0);
  });

  it('PUR-FA03 TC3 #2097 TC2 refuses a package a draft receipt of the same expected receipt already received, and accepts it once that receipt is discarded', async () => {
    const scene = await setUpScene();
    await scan({ goodsReceiptId: scene.goodsReceiptId, packageId: scene.rollId });
    const secondReceiptId = await openAnotherDraft(scene);

    await expect(
      scan({ goodsReceiptId: secondReceiptId, packageId: scene.rollId }),
    ).rejects.toMatchObject({ refusalCode: 'package_already_received' });
    await setReceiptStatus(scene.goodsReceiptId, { status: 'discarded' });
    await scan({ goodsReceiptId: secondReceiptId, packageId: scene.rollId });

    expect(await storedUnits(secondReceiptId)).toHaveLength(1);
  });

  it('PUR-FA03 TC4 refuses a pallet code used with another type', async () => {
    const { goodsReceiptId, rollId, cartonId } = await setUpScene();
    await scan({ goodsReceiptId, packageId: rollId });

    await expect(
      scan({
        goodsReceiptId,
        packageId: cartonId,
        pallet: { code: PALLET.code, typeKey: 'crate' },
      }),
    ).rejects.toMatchObject({ refusalCode: 'pallet_type_differs' });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(1);
  });

  it('PUR-FA03 TC4 refuses a closed pallet', async () => {
    const { goodsReceiptId, rollId, cartonId } = await setUpScene();
    await scan({ goodsReceiptId, packageId: rollId });
    const [pallet] = await storedPallets(goodsReceiptId);
    await closePallet(pallet?.id ?? '');

    await expect(scan({ goodsReceiptId, packageId: cartonId })).rejects.toMatchObject({
      refusalCode: 'pallet_closed',
    });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(1);
  });

  it('PUR-FA03 TC4 refuses a pallet code that is a package code of the expected receipt', async () => {
    const { goodsReceiptId, rollId, cartonCode } = await setUpScene();

    await expect(
      scan({ goodsReceiptId, packageId: rollId, pallet: { code: cartonCode, typeKey: 'pallet' } }),
    ).rejects.toMatchObject({ refusalCode: 'pallet_code_is_a_package' });
    expect(await storedPallets(goodsReceiptId)).toHaveLength(0);
  });

  it('PUR-FA03 TC5 runs as many selects for a receipt that declares many packages as for one that declares few', async () => {
    const scene = await setUpScene();
    const writer = writerAt(home().tenant, 0);
    const at = home();
    const caller = await callerWith(at.user);
    const command = recordReceivedUnitCommand(optionsFor(at, directory));
    const selectsOfScan = (packageId: string, palletCode: string) =>
      selectsRunBy((db) =>
        executeCommand(
          { ...caller, db },
          command,
          scanBody({
            goodsReceiptId: scene.goodsReceiptId,
            packageId,
            pallet: { code: palletCode, typeKey: PALLET.typeKey },
          }),
        ),
      );
    const fewDeclared = await selectsOfScan(scene.rollId, 'PAL-FEW');
    await readAs(at.user, async (tx) => {
      for (let position = 0; position < DECLARED_PACKAGES_BESIDE_ONE_SCAN; position += 1) {
        await insertDeclaredPackage(tx, writer, {
          expectedReceiptId: scene.expectedReceiptId,
          expectedReceiptLineId: scene.expectedLineId,
        });
      }
    });

    const manyDeclared = await selectsOfScan(scene.cartonId, 'PAL-MANY');

    expect(manyDeclared).toBe(fewDeclared);
  });

  it('PUR-FA03 TC5 refuses a package of another expected receipt', async () => {
    const { goodsReceiptId, otherReceiptPackageId } = await setUpScene();

    await expect(scan({ goodsReceiptId, packageId: otherReceiptPackageId })).rejects.toMatchObject({
      refusalCode: 'package_not_on_receipt',
    });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(0);
  });

  it('PUR-FA03 TC5 refuses an attribute sourced from the supplier as invalid input', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();

    await expect(
      scan({ goodsReceiptId, packageId: rollId, attributes: [{ ...length, source: 'supplier' }] }),
    ).rejects.toMatchObject({ code: WriteErrorCode.invalid });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(0);
  });

  it.each([
    ['a value that does not fit its type', { ...length, value: 'long' }],
    ['a code the package type does not have', { ...length, code: 'colour', unit: undefined }],
  ])('PUR-FA03 TC5 refuses %s as package_attribute_invalid', async (_scenario, attribute) => {
    const { goodsReceiptId, rollId } = await setUpScene();

    await expect(
      scan({ goodsReceiptId, packageId: rollId, attributes: [attribute] }),
    ).rejects.toMatchObject({ refusalCode: 'package_attribute_invalid' });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(0);
  });

  it('PUR-FA03 TC5 refuses supplier and measured values that together pass the limit, naming the attribute', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();
    const writer = writerAt(home().tenant, 0);
    await readAs(home().user, async (tx) => {
      for (let position = 0; position < SUPPLIER_ATTRIBUTES_BESIDE_ONE_SCAN; position += 1) {
        await insertDeclaredAttribute(tx, writer, {
          expectedReceiptUnitId: rollId,
          attributeCode: `supplier_${position}`,
        });
      }
    });

    await expect(
      scan({ goodsReceiptId, packageId: rollId, attributes: [length, dyedOn] }),
    ).rejects.toMatchObject({
      refusalCode: 'package_attribute_invalid',
      fields: [{ message: expect.stringContaining('dyed_on') }],
    });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(0);
    const recorded = await scan({ goodsReceiptId, packageId: rollId, attributes: [length] });
    expect(await storedAttributes(recorded.data.unitId)).toHaveLength(1);
  });

  it.each([
    ['confirmed', 'confirmedReceiptId'],
    ['discarded', 'discardedReceiptId'],
  ] as const)('PUR-FA03 TC6 refuses a %s receipt as not a draft', async (_status, receipt) => {
    const scene = await setUpScene();
    const goodsReceiptId = scene[receipt];

    await expect(scan({ goodsReceiptId, packageId: scene.rollId })).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
    });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(0);
  });

  it('PUR-FA03 TC6 refuses a scan that waited on the row lock while a confirm committed, and stores no unit', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();
    const waiting: Promise<unknown>[] = [];

    await readAs(home().user, async (tx) => {
      await lockGoodsReceipt(tx, goodsReceiptId);
      waiting.push(
        scan({ goodsReceiptId, packageId: rollId }).then(
          () => 'recorded',
          (error: unknown) => error,
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS));
      await tx
        .update(goodsReceipt)
        .set({ status: 'confirmed' })
        .where(eq(goodsReceipt.id, goodsReceiptId));
    });

    expect(await waiting[0]).toMatchObject({ code: WriteErrorCode.invalid });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(0);
    expect(await storedPallets(goodsReceiptId)).toHaveLength(0);
  });

  it('PUR-FA03 TC7 refuses a unit when the receipt already holds the most it takes', async () => {
    const scene = await setUpScene();
    await seedUnits(scene, RECEIPT_UNIT_LIMIT);

    await expect(
      scan({ goodsReceiptId: scene.goodsReceiptId, packageId: scene.rollId }),
    ).rejects.toMatchObject({ refusalCode: 'received_units_limit_reached' });
    expect(await storedUnits(scene.goodsReceiptId)).toHaveLength(RECEIPT_UNIT_LIMIT);
  });

  it('PUR-FA03 TC8 refuses a caller without the save key and a caller whose scope omits the branch', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();
    const at = home();
    const elsewhere = at.tenant.users.branch[1];
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch user');
    }

    await expect(
      scan({ goodsReceiptId, packageId: rollId }, ['purchasing.goods-receipt.view']),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      executeCommand(
        await callerWith(elsewhere),
        recordReceivedUnitCommand(optionsFor(at, directory)),
        scanBody({ goodsReceiptId, packageId: rollId }),
      ),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await storedUnits(goodsReceiptId)).toHaveLength(0);
  });
});
