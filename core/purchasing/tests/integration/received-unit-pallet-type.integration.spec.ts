import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { recordReceivedUnitCommand, type PackageType } from '../../index';
import { goodsReceiptPallet, goodsReceiptReceivedUnit } from '../../infra/received-unit-schema';
import { fakePackageTypes } from '../fake-package-ports';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  optionsFor,
  readAs,
} from './command-fixture';
import { insertDeclaredPackage, insertDocumentChain, writerAt } from './purchasing-fixtures';

const directory = new Directory();

const CARTON_PALLET = 'carton_pallet';
const CRATE = 'crate';
const typesOfAPack: readonly PackageType[] = [
  ...fakePackageTypes,
  { typeKey: CARTON_PALLET, label: 'Carton pallet', attributes: [], mayContain: ['carton'] },
  { typeKey: CRATE, label: 'Crate', attributes: [], mayContain: [] },
];

interface Scene {
  goodsReceiptId: string;
  rollId: string;
  cartonId: string;
  secondCartonId: string;
}

async function setUpScene(): Promise<Scene> {
  const writer = writerAt(home().tenant, 0);
  return readAs(home().user, async (tx) => {
    const chain = await insertDocumentChain(tx, writer);
    const parent = {
      expectedReceiptId: chain.expectedReceiptId,
      expectedReceiptLineId: chain.expectedLineId,
    };
    const declare = (label: string, typeKey: string, quantityUnit: string) =>
      insertDeclaredPackage(tx, writer, {
        ...parent,
        label,
        packageCode: `PKG-${label}`,
        typeKey,
        quantityValue: '12',
        quantityUnit,
      });
    const rollId = await declare('ROLL-1', 'roll', 'MTR');
    const cartonId = await declare('CARTON-1', 'carton', 'EA');
    const secondCartonId = await declare('CARTON-2', 'carton', 'EA');
    return { goodsReceiptId: chain.receiptId, rollId, cartonId, secondCartonId };
  });
}

/** Scans with a host that gives these package types; without them the host gives no `mayContain`. */
async function scan(
  body: { goodsReceiptId: string; packageId: string; palletTypeKey: string; commandId?: string },
  packageTypes?: readonly PackageType[],
) {
  const at = home();
  const options = optionsFor(at, directory);
  const withTypes = {
    ...options,
    ports: { ...options.ports, ...(packageTypes && { packageTypes: () => packageTypes }) },
  };
  return executeCommand(await callerWith(at.user), recordReceivedUnitCommand(withTypes), {
    commandId: body.commandId ?? uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId: body.goodsReceiptId,
    packageId: body.packageId,
    attributes: [],
    pallet: { code: 'PAL-1', typeKey: body.palletTypeKey },
  });
}

async function storedUnitCount(goodsReceiptId: string): Promise<number> {
  const rows = await readAs(home().user, (tx) =>
    tx
      .select({ id: goodsReceiptReceivedUnit.id })
      .from(goodsReceiptReceivedUnit)
      .where(eq(goodsReceiptReceivedUnit.goodsReceiptId, goodsReceiptId)),
  );
  return rows.length;
}

async function storedPalletCount(goodsReceiptId: string): Promise<number> {
  const rows = await readAs(home().user, (tx) =>
    tx
      .select({ id: goodsReceiptPallet.id })
      .from(goodsReceiptPallet)
      .where(eq(goodsReceiptPallet.goodsReceiptId, goodsReceiptId)),
  );
  return rows.length;
}

describe('purchasing received unit on a pallet type', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#908 TC1 refuses a new pallet of a type that may not hold the package type and stores nothing', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();

    await expect(
      scan({ goodsReceiptId, packageId: rollId, palletTypeKey: CARTON_PALLET }, typesOfAPack),
    ).rejects.toMatchObject({
      refusalCode: 'pallet_type_may_not_hold',
      fields: [
        { field: 'pallet', message: expect.stringContaining(`${CARTON_PALLET} may not hold roll`) },
      ],
    });
    expect(await storedUnitCount(goodsReceiptId)).toBe(0);
    expect(await storedPalletCount(goodsReceiptId)).toBe(0);
  });

  it('#908 TC1 refuses a type that holds no package, and a replayed command id returns the refusal again', async () => {
    const { goodsReceiptId, cartonId } = await setUpScene();
    const commandId = uuidv7();
    const body = { goodsReceiptId, packageId: cartonId, palletTypeKey: CRATE, commandId };

    await expect(scan(body, typesOfAPack)).rejects.toMatchObject({
      refusalCode: 'pallet_type_may_not_hold',
    });
    await expect(scan(body, typesOfAPack)).rejects.toMatchObject({
      refusalCode: 'pallet_type_may_not_hold',
    });
    expect(await storedUnitCount(goodsReceiptId)).toBe(0);
  });

  it('#908 TC1 refuses a package for an open pallet whose stored type may not hold it', async () => {
    const { goodsReceiptId, rollId, cartonId } = await setUpScene();
    await scan({ goodsReceiptId, packageId: cartonId, palletTypeKey: CARTON_PALLET }, typesOfAPack);

    await expect(
      scan({ goodsReceiptId, packageId: rollId, palletTypeKey: CARTON_PALLET }, typesOfAPack),
    ).rejects.toMatchObject({ refusalCode: 'pallet_type_may_not_hold' });
    expect(await storedUnitCount(goodsReceiptId)).toBe(1);
  });

  it('#908 TC2 accepts a type that may hold the package, on a new and on an open pallet', async () => {
    const { goodsReceiptId, cartonId, secondCartonId } = await setUpScene();
    const opened = await scan(
      { goodsReceiptId, packageId: cartonId, palletTypeKey: CARTON_PALLET },
      typesOfAPack,
    );
    const second = await scan(
      { goodsReceiptId, packageId: secondCartonId, palletTypeKey: CARTON_PALLET },
      typesOfAPack,
    );

    expect(opened.data.pallet.unitCount).toBe(1);
    expect(second.data.pallet.unitCount).toBe(2);
  });

  it('#908 TC3 scans as before when the host gives no mayContain', async () => {
    const { goodsReceiptId, rollId } = await setUpScene();

    const recorded = await scan(
      { goodsReceiptId, packageId: rollId, palletTypeKey: CARTON_PALLET },
      [...fakePackageTypes, { typeKey: CARTON_PALLET, label: 'Carton pallet', attributes: [] }],
    );

    expect(recorded.data.pallet).toMatchObject({ typeKey: CARTON_PALLET, unitCount: 1 });
    expect(await storedUnitCount(goodsReceiptId)).toBe(1);
  });
});
