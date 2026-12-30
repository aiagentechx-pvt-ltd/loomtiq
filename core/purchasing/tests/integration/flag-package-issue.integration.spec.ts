import { packageIssueErrors, packageWeightErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, WriteErrorCode, type CommandDefinition } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  flagPackageIssueCommand,
  saveGoodsReceiptDraftCommand,
  type WordedReason,
} from '../../index';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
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
  readerFor,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import { declaredPackageIds, submitWithPackages } from './package-weight-fixture';
import { uploadPhoto } from './photo-upload-fixture';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};
const editionReasons: readonly WordedReason[] = [
  { code: 'reason_a', label: 'Reason A' },
  { code: 'reason_b', label: 'Reason B' },
];

async function run<Input, Result>(command: CommandDefinition<Input, Result>, body: object) {
  return executeCommand(await callerWith(home().user), command, body);
}

/** A draft over an expected receipt with two declared packages on its first line. */
async function draftWithPackages() {
  const lineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitWithPackages(directory, parties, lineIds);
  const body = draftBody(parties, lineIds, { expectedReceiptId });
  const saved = await run(saveGoodsReceiptDraftCommand(optionsFor(home(), directory)), body);
  const [packageId] = await declaredPackageIds();
  if (!packageId) {
    throw new Error('the expected receipt needs a declared package');
  }
  return { goodsReceiptId: saved.data.goodsReceiptId, packageId, body };
}

function flagBody(
  flagged: { goodsReceiptId: string; packageId: string },
  overrides: { commandId?: string; reasonCode?: string; photoFileIds?: string[] } = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId: flagged.goodsReceiptId,
    packageId: flagged.packageId,
    reasonCode: 'reason_a',
    photoFileIds: [],
    ...overrides,
  };
}

async function flag(
  body: ReturnType<typeof flagBody>,
  who: { granted?: readonly string[]; reasons?: readonly WordedReason[] } = {},
) {
  const { granted = ALL_KEYS, reasons = editionReasons } = who;
  const options = optionsFor(home(), directory, { granted });
  const ports = { ...options.ports, packageIssueReasons: () => reasons };
  const flagged = await executeCommand(
    await callerWith(home().user, granted),
    flagPackageIssueCommand({ ...options, ports }),
    body,
  );
  return flagged.data;
}

function readReceipt(goodsReceiptId: string, reasons = editionReasons) {
  const reader = readerFor(home().user, directory);
  const ports = { ...reader.ports, packageIssueReasons: () => reasons };
  return readGoodsReceipt({ ...reader, ports }, goodsReceiptId);
}

async function confirm(goodsReceiptId: string, inventory = new FakeInventory()) {
  await run(confirmGoodsReceiptCommand(optionsFor(home(), directory, { inventory })), {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    goodsReceiptId,
    expectedVersion: 1,
  });
}

describe('flagging a package while receiving', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#1750 TC1 flags a package with its reason, its photos, and who flagged it when', async () => {
    const receipt = await draftWithPackages();
    const photo = await uploadPhoto(home().user);

    const { issueId } = await flag(flagBody(receipt, { photoFileIds: [photo] }));

    const { packageIssues, photoFileIds } = await readReceipt(receipt.goodsReceiptId);
    expect(packageIssues).toEqual([
      {
        issueId,
        packageId: receipt.packageId,
        packageCode: 'PKG-000001',
        packageLabel: 'item_a-1',
        reason: { code: 'reason_a', label: 'Reason A' },
        photoFileIds: [photo],
        flaggedAt: expect.any(String) as string,
        flaggedBy: { id: home().user.id, name: home().user.email },
      },
    ]);
    expect(photoFileIds).toEqual([]);
    expect(await auditedValues(home().user, issueId, 'reason_code')).toEqual(['reason_a']);
  });

  it('#2388 TC2 #2392 TC1 refuses a draft save that names the photo of a flagged package, with its code', async () => {
    const receipt = await draftWithPackages();
    const photo = await uploadPhoto(home().user);
    await flag(flagBody(receipt, { photoFileIds: [photo] }));

    const naming = {
      ...receipt.body,
      commandId: uuidv7(),
      goodsReceiptId: receipt.goodsReceiptId,
      expectedVersion: 1,
      photoFileIds: [photo],
    };

    await expect(
      run(saveGoodsReceiptDraftCommand(optionsFor(home(), directory)), naming),
    ).rejects.toMatchObject({
      fields: [
        {
          field: 'photoFileIds',
          message: `Photo ${photo} belongs to the flagged package PKG-000001.`,
        },
      ],
    });
  });

  it('#1750 TC1 keeps both issues of a package that is flagged twice, oldest first', async () => {
    const receipt = await draftWithPackages();

    await flag(flagBody(receipt, { reasonCode: 'reason_b' }));
    await flag(flagBody(receipt, { reasonCode: 'reason_a' }));

    const { packageIssues } = await readReceipt(receipt.goodsReceiptId);
    expect(packageIssues.map((issue) => issue.reason.code)).toEqual(['reason_b', 'reason_a']);
  });

  it('shows the code of a reason that the edition no longer has', async () => {
    const receipt = await draftWithPackages();
    await flag(flagBody(receipt));

    const { packageIssues } = await readReceipt(receipt.goodsReceiptId, []);

    expect(packageIssues[0]?.reason).toEqual({ code: 'reason_a', label: 'reason_a' });
  });

  it('#1750 TC2 refuses a reason the edition does not have, naming it', async () => {
    const receipt = await draftWithPackages();

    await expect(flag(flagBody(receipt, { reasonCode: 'reason_z' }))).rejects.toMatchObject({
      refusalCode: packageIssueErrors.reasonUnknown.code,
      fields: [{ field: 'reasonCode', message: expect.stringContaining('reason_z') as string }],
    });

    expect((await readReceipt(receipt.goodsReceiptId)).packageIssues).toEqual([]);
  });

  it('#1750 TC2 refuses every flag when the edition has no reasons', async () => {
    const receipt = await draftWithPackages();

    await expect(flag(flagBody(receipt), { reasons: [] })).rejects.toMatchObject({
      refusalCode: packageIssueErrors.notAvailable.code,
    });
  });

  it('#1750 TC3 stores a repeated command once, also with a photo', async () => {
    const receipt = await draftWithPackages();
    const body = flagBody(receipt, { photoFileIds: [await uploadPhoto(home().user)] });

    const first = await flag(body);
    const again = await flag(body);

    expect(again).toEqual(first);
    expect((await readReceipt(receipt.goodsReceiptId)).packageIssues).toHaveLength(1);
  });

  it('#1750 TC4 refuses a confirmed receipt', async () => {
    const receipt = await draftWithPackages();
    await confirm(receipt.goodsReceiptId);

    await expect(flag(flagBody(receipt))).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
      fields: [{ message: 'The goods receipt is already confirmed.' }],
    });
  });

  it('#1750 TC4 refuses a discarded receipt', async () => {
    const receipt = await draftWithPackages();
    const { goodsReceiptId } = receipt;
    await run(discardGoodsReceiptDraftCommand(optionsFor(home(), directory)), {
      commandId: uuidv7(),
      goodsReceiptId,
      expectedVersion: 1,
      reason: 'Counted twice',
    });

    await expect(flag(flagBody(receipt))).rejects.toMatchObject({
      fields: [{ message: 'The goods receipt is already discarded.' }],
    });
  });

  it('#1750 TC5 changes no version, no quantity and no posting', async () => {
    const receipt = await draftWithPackages();
    const before = await readReceipt(receipt.goodsReceiptId);
    const inventory = new FakeInventory();

    await flag(flagBody(receipt));
    const after = await readReceipt(receipt.goodsReceiptId);
    await confirm(receipt.goodsReceiptId, inventory);

    expect({ ...after, packageIssues: [] }).toEqual(before);
    expect(
      inventory.receiveCalls.flatMap((call) => call.lines.map((line) => line.quantity)),
    ).toEqual(receipt.body.lines.map((line) => line.countedQuantity));
  });

  it('refuses a package of another delivery', async () => {
    const receipt = await draftWithPackages();

    await expect(flag(flagBody({ ...receipt, packageId: uuidv7() }))).rejects.toMatchObject({
      refusalCode: packageWeightErrors.packageNotOnReceipt.code,
    });
  });

  it('refuses to move a draft with a flagged package to another delivery', async () => {
    const receipt = await draftWithPackages();
    await flag(flagBody(receipt));

    await expect(
      run(saveGoodsReceiptDraftCommand(optionsFor(home(), directory)), {
        ...receipt.body,
        commandId: uuidv7(),
        goodsReceiptId: receipt.goodsReceiptId,
        expectedVersion: 1,
        expectedReceiptId: null,
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'expectedReceiptId' }] });
  });

  it('refuses a photo that the receipt already holds, naming the field', async () => {
    const receipt = await draftWithPackages();
    const photo = await uploadPhoto(home().user);
    await flag(flagBody(receipt, { photoFileIds: [photo] }));

    await expect(flag(flagBody(receipt, { photoFileIds: [photo] }))).rejects.toMatchObject({
      fields: [{ field: 'photoFileIds', message: expect.stringContaining(photo) as string }],
    });
  });

  it('refuses a caller without the right to save a goods receipt', async () => {
    const receipt = await draftWithPackages();

    await expect(
      flag(flagBody(receipt), { granted: ['purchasing.goods-receipt.view'] }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
  });
});
