import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, WriteErrorCode } from '@loomtiq/write';
import { closePalletCommand, recordReceivedUnitCommand } from '../../index';
import { goodsReceipt } from '../../infra/schema';
import { goodsReceiptPalletClosure } from '../../infra/received-unit-schema';
import { insertPallet, insertReceivedUnit } from '../../infra/received-unit-repository';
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
import {
  insertDeclaredPackage,
  insertDocumentChain,
  insertGoodsReceipt,
  writerAt,
} from './purchasing-fixtures';

const directory = new Directory();

const PALLET = { code: 'PAL-1', typeKey: 'pallet' };
const UNITS_ON_PALLET = 18;

interface Scene {
  goodsReceiptId: string;
  confirmedReceiptId: string;
  spareBoxId: string;
}

/** A draft receipt with a pallet of 18 units, one more declared box not yet scanned, and a confirmed receipt. */
async function setUpScene(): Promise<Scene> {
  const at = home();
  const writer = writerAt(at.tenant, 0);
  const stamp = { tenantId: at.tenant.id, actorId: at.user.id, at: new Date(), version: 1 };
  const by = { id: at.user.id, name: 'Sample Clerk' };
  return readAs(at.user, async (tx) => {
    const chain = await insertDocumentChain(tx, writer);
    const parent = {
      expectedReceiptId: chain.expectedReceiptId,
      expectedReceiptLineId: chain.expectedLineId,
      typeKey: 'box',
      quantityUnit: 'EA',
    };
    const goodsReceiptRef = { id: chain.receiptId, branchId: at.branch.id };
    const palletId = await insertPallet(tx, {
      goodsReceipt: goodsReceiptRef,
      ...PALLET,
      by,
      stamp,
    });
    for (let position = 0; position < UNITS_ON_PALLET; position += 1) {
      await insertReceivedUnit(tx, {
        goodsReceipt: goodsReceiptRef,
        expectedReceiptUnitId: await insertDeclaredPackage(tx, writer, parent),
        goodsReceiptPalletId: palletId,
        code: `SEED-${position}`,
        typeKey: 'box',
        quantity: { value: '1', unit: 'EA' },
        attributes: [],
        by,
        stamp,
      });
    }
    return {
      goodsReceiptId: chain.receiptId,
      spareBoxId: await insertDeclaredPackage(tx, writer, parent),
      confirmedReceiptId: await insertGoodsReceipt(tx, writer, {
        expectedReceiptId: chain.expectedReceiptId,
        status: 'confirmed',
        number: 'GRN-00099',
      }),
    };
  });
}

function closeBody(goodsReceiptId: string, palletCode: string, commandId = uuidv7()) {
  return { commandId, businessDate: HOST_BUSINESS_DATE, goodsReceiptId, palletCode };
}

async function close(body: ReturnType<typeof closeBody>, granted: readonly string[] = ALL_KEYS) {
  const at = home();
  return executeCommand(
    await callerWith(at.user, granted),
    closePalletCommand(optionsFor(at, directory, { granted })),
    body,
  );
}

function storedClosures() {
  return readAs(home().user, (tx) => tx.select().from(goodsReceiptPalletClosure));
}

/** The receipt's stored version, read from the one row of that id. */
function versionOf(goodsReceiptId: string): Promise<readonly number[]> {
  return readAs(home().user, async (tx) => {
    const rows = await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, goodsReceiptId));
    return rows.map((row) => row.version);
  });
}

describe('purchasing pallet close', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('PUR-FA04 TC1 closes an open pallet with who and when, answers its unit count, audits the closure and leaves the version', async () => {
    const { goodsReceiptId } = await setUpScene();
    const versionBefore = await versionOf(goodsReceiptId);

    const closed = await close(closeBody(goodsReceiptId, PALLET.code));

    expect(closed.data).toMatchObject({
      goodsReceiptId,
      palletCode: PALLET.code,
      unitCount: UNITS_ON_PALLET,
    });
    const [closure] = await storedClosures();
    expect(closure).toMatchObject({ closedById: home().user.id });
    expect(closure?.closedAt).toBeInstanceOf(Date);
    expect(await auditedValues(home().user, closure?.id ?? '', 'pallet_code')).toEqual([
      PALLET.code,
    ]);
    expect(await versionOf(goodsReceiptId)).toBe(versionBefore);
  });

  it('PUR-FA04 TC2 refuses a unit recorded onto a closed pallet', async () => {
    const { goodsReceiptId, spareBoxId } = await setUpScene();
    await close(closeBody(goodsReceiptId, PALLET.code));
    const at = home();

    await expect(
      executeCommand(
        await callerWith(at.user),
        recordReceivedUnitCommand(optionsFor(at, directory)),
        {
          commandId: uuidv7(),
          businessDate: HOST_BUSINESS_DATE,
          goodsReceiptId,
          packageId: spareBoxId,
          attributes: [],
          pallet: PALLET,
        },
      ),
    ).rejects.toMatchObject({ refusalCode: 'pallet_closed' });
  });

  it('PUR-FA04 TC3 refuses a code with no unit on the receipt, refuses a closed pallet for a new command and replays the same command', async () => {
    const { goodsReceiptId } = await setUpScene();
    const commandId = uuidv7();

    await expect(close(closeBody(goodsReceiptId, 'PAL-NONE'))).rejects.toMatchObject({
      refusalCode: 'pallet_not_on_receipt',
    });
    const first = await close(closeBody(goodsReceiptId, PALLET.code, commandId));
    await expect(close(closeBody(goodsReceiptId, PALLET.code))).rejects.toMatchObject({
      refusalCode: 'pallet_already_closed',
    });
    expect((await close(closeBody(goodsReceiptId, PALLET.code, commandId))).data).toEqual(
      first.data,
    );
    expect(await storedClosures()).toHaveLength(1);
  });

  it('PUR-FA04 TC4 refuses a confirmed receipt as not a draft and a caller without the save key', async () => {
    const { goodsReceiptId, confirmedReceiptId } = await setUpScene();

    await expect(close(closeBody(confirmedReceiptId, PALLET.code))).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
    });
    await expect(
      close(closeBody(goodsReceiptId, PALLET.code), ['purchasing.goods-receipt.view']),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await storedClosures()).toHaveLength(0);
  });
});
