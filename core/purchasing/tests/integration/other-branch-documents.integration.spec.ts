import { packingListErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  saveExpectedReceiptCommand,
  saveGoodsReceiptDraftCommand,
  voidExpectedReceiptCommand,
} from '../../index';
import {
  expectedReceipt,
  expectedReceiptLine,
  goodsReceipt,
  goodsReceiptLine,
} from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  leftBehind,
  optionsFor,
  otherBranch,
  readAs,
} from './command-fixture';
import {
  draftBody,
  expectedReceiptBody,
  placeOrder,
  placeOrderWith,
  submitExpected,
  type Parties,
} from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

async function run<Input, Result>(command: CommandDefinition<Input, Result>, body: object) {
  return executeCommand(await callerWith(home().user), command, body);
}

/** Every receipt row, with the command receipts and audit rows a refused save must not leave. */
async function stored() {
  const rows = await readAs(home().user, async (tx) => ({
    expectedReceipts: await tx.select().from(expectedReceipt),
    expectedLines: await tx.select().from(expectedReceiptLine),
    goodsReceipts: await tx.select().from(goodsReceipt),
    goodsReceiptLines: await tx.select().from(goodsReceiptLine),
  }));
  return { ...rows, leftBehind: await leftBehind(home().user) };
}

const lineRefusal = {
  code: 'WRITE-001',
  fields: [
    {
      field: 'lines.0.purchaseOrderLineId',
      message: purchasingCommandErrors.purchaseOrderNotOpen.message,
    },
  ],
};
const expectedReceiptRefusal = {
  code: 'WRITE-001',
  fields: [{ field: 'expectedReceiptId', message: 'The expected receipt was not found.' }],
};

const submitHomeReceipt = (lineIds: string[], supplierDocumentRef?: string) =>
  submitExpected(directory, parties, { lineIds, arrival: HOST_BUSINESS_DATE, supplierDocumentRef });

/** A submitted home receipt that was then taken out of use. */
async function voidHomeReceipt(lineIds: string[], supplierDocumentRef?: string): Promise<string> {
  const id = await submitHomeReceipt(lineIds, supplierDocumentRef);
  await run(voidExpectedReceiptCommand(optionsFor(home(), directory)), {
    commandId: uuidv7(),
    expectedReceiptId: id,
    expectedVersion: 2,
    reason: 'The supplier cancelled the shipment.',
  });
  return id;
}

/** The other branch's own confirmed order lines, and its draft save. */
async function otherBranchReceiving() {
  await createSeries(otherBranch(), 'B-');
  const options = optionsFor(otherBranch(), directory);
  return {
    save: saveGoodsReceiptDraftCommand(options),
    lineIds: await placeOrderWith(options, parties),
  };
}

/** An expected receipt the other branch cannot receive against, by how it came to be. */
const UNUSABLE_RECEIPTS: readonly (readonly [string, () => Promise<string>])[] = [
  ['of another branch', async () => submitHomeReceipt(await placeOrder(directory, parties))],
  [
    'of another branch that was voided',
    async () => voidHomeReceipt(await placeOrder(directory, parties)),
  ],
  ['that does not exist', () => Promise.resolve(uuidv7())],
];

describe('purchasing receipts that name a document of another branch', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it("#1139 TC1 refuses an expected receipt that names another branch's order line, as for an unknown line", async () => {
    const lineIds = await placeOrder(directory, parties);
    const before = await stored();
    const otherBranchSave = saveExpectedReceiptCommand(optionsFor(otherBranch(), directory));
    const plan = { arrival: HOST_BUSINESS_DATE };

    await expect(
      run(otherBranchSave, expectedReceiptBody(parties, { ...plan, lineIds })),
    ).rejects.toMatchObject(lineRefusal);
    await expect(
      run(otherBranchSave, expectedReceiptBody(parties, { ...plan, lineIds: [uuidv7()] })),
    ).rejects.toMatchObject(lineRefusal);

    expect(await stored()).toEqual(before);
  });

  it("#1139 TC1 refuses a goods receipt draft that names another branch's order line, as for an unknown line", async () => {
    const lineIds = await placeOrder(directory, parties);
    const before = await stored();
    const otherBranchSave = saveGoodsReceiptDraftCommand(optionsFor(otherBranch(), directory));

    await expect(run(otherBranchSave, draftBody(parties, lineIds))).rejects.toMatchObject(
      lineRefusal,
    );
    await expect(
      run(otherBranchSave, draftBody(parties, [uuidv7(), uuidv7()])),
    ).rejects.toMatchObject(lineRefusal);

    expect(await stored()).toEqual(before);
  });

  it.each(UNUSABLE_RECEIPTS)(
    '#1139 TC2 refuses a new draft for an expected receipt %s',
    async (_name, makeUnusableReceipt) => {
      const { save, lineIds } = await otherBranchReceiving();
      const expectedReceiptId = await makeUnusableReceipt();
      const before = await stored();

      await expect(
        run(save, draftBody(parties, lineIds, { expectedReceiptId })),
      ).rejects.toMatchObject(expectedReceiptRefusal);

      expect(await stored()).toEqual(before);
    },
  );

  it.each(UNUSABLE_RECEIPTS)(
    '#1139 TC2 refuses to move a draft onto an expected receipt %s',
    async (_name, makeUnusableReceipt) => {
      const { save, lineIds } = await otherBranchReceiving();
      const draft = await run(save, draftBody(parties, lineIds));
      const expectedReceiptId = await makeUnusableReceipt();
      const before = await stored();
      const movedDraft = draftBody(parties, lineIds, {
        expectedReceiptId,
        goodsReceiptId: draft.data.goodsReceiptId,
        expectedVersion: 1,
      });

      await expect(run(save, movedDraft)).rejects.toMatchObject(expectedReceiptRefusal);

      expect(await stored()).toEqual(before);
    },
  );

  it('#1169 TC1 lets only its own branch replace a voided expected receipt', async () => {
    const supplierDocumentRef = 'DN-1';
    const homeLineIds = await placeOrder(directory, parties);
    const replaces = await voidHomeReceipt(homeLineIds, supplierDocumentRef);
    const { lineIds } = await otherBranchReceiving();
    const before = await stored();
    const replacementOf = (orderLineIds: string[]) => ({
      ...expectedReceiptBody(parties, {
        lineIds: orderLineIds,
        arrival: HOST_BUSINESS_DATE,
        supplierDocumentRef,
      }),
      replaces,
    });

    await expect(
      run(saveExpectedReceiptCommand(optionsFor(otherBranch(), directory)), replacementOf(lineIds)),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'replaces', message: packingListErrors.replacesInvalid.message }],
    });
    expect(await stored()).toEqual(before);

    const ownBranchSave = saveExpectedReceiptCommand(optionsFor(home(), directory));
    const replacement = await run(ownBranchSave, replacementOf(homeLineIds));
    expect(replacement.data.expectedReceiptId).not.toBe(replaces);
  });
});
