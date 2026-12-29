import { goodsReceiptDetailSchema, purchasingCommandErrors } from '@loomtiq/contracts';
import { readExpectedReceipt } from '../../application/read-expected-receipt';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { ALL_KEYS, createSeries, home, readAs } from './command-fixture';
import {
  confirmCount,
  declareDelivery,
  parties,
  readerAtDesk,
  saveCount,
  type CountedLine,
} from './parts-desk';
import {
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertOrder,
  insertOrderLine,
} from './purchasing-fixtures';
import { confirmedBeforeParts, partlyReceived } from './rest-fixture';

const withoutApprove = ALL_KEYS.filter((key) => !key.endsWith('goods-receipt.approve'));
const pieces = (value: string) => ({ value, unit: 'EA' });
const homeWriter = () => ({ tenant: home().tenant, branchId: home().branch.id });

const progressOn = async (expectedReceiptId: string) =>
  (await readExpectedReceipt(readerAtDesk(), expectedReceiptId)).lines.map((line) => line.progress);

/** A draft of a delivery of 86 that is short, with one decision on all that is missing. */
async function countOf86(counted: string, short: NonNullable<CountedLine['shorts']>[number]) {
  const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
  const [orderLineId = ''] = orderLineIds;
  return saveCount(expectedReceiptId, [{ orderLineId, counted, shorts: [short] }]);
}

beforeEach(async () => {
  await createSeries(home());
});

describe('reading a delivery received in parts', () => {
  it('#2107 TC1 says on each line what is declared and still expected', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');

    expect(await progressOn(expectedReceiptId)).toEqual([
      {
        declared: pieces('86'),
        stillExpected: pieces('4'),
        closed: pieces('0'),
        damagedOrWrong: pieces('0'),
      },
    ]);
  });

  it('#2182 says to staff what was closed on each line, and not to a supplier', async () => {
    const { expectedReceiptId } = await partlyReceived('80', '4');
    const asSupplier = { ...readerAtDesk(), partyId: parties.supplierId };

    expect(await progressOn(expectedReceiptId)).toMatchObject([{ closed: pieces('2') }]);
    const [line] = (await readExpectedReceipt(asSupplier, expectedReceiptId)).lines;
    expect(line?.progress).toEqual({ declared: pieces('86'), stillExpected: pieces('4') });
  });

  it('#2390 TC5 says to staff what was damaged on earlier parts, and not to a supplier', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;
    const shorts = [{ quantity: '4', disposition: 'keep_open' as const }];
    await confirmCount(
      await saveCount(expectedReceiptId, [{ orderLineId, counted: '82', shorts, damaged: '3' }]),
    );
    const asSupplier = { ...readerAtDesk(), partyId: parties.supplierId };

    expect(await progressOn(expectedReceiptId)).toMatchObject([{ damagedOrWrong: pieces('3') }]);
    const [line] = (await readExpectedReceipt(asSupplier, expectedReceiptId)).lines;
    expect(line?.progress).toEqual({ declared: pieces('86'), stillExpected: pieces('4') });
  });

  it('#2107 TC2 expects all of a delivery without a part, and nothing of one confirmed before parts were kept', async () => {
    const { expectedReceiptId: untouched } = await declareDelivery(['86']);
    const beforeParts = await confirmedBeforeParts();

    expect(await progressOn(untouched)).toEqual([
      {
        declared: pieces('86'),
        stillExpected: pieces('86'),
        closed: pieces('0'),
        damagedOrWrong: pieces('0'),
      },
    ]);
    expect(await progressOn(beforeParts)).toEqual([
      {
        declared: pieces('86'),
        stillExpected: pieces('0'),
        closed: pieces('0'),
        damagedOrWrong: pieces('0'),
      },
    ]);
  });

  it('#2107 TC3 compares the second part with what is still expected', async () => {
    const { expectedReceiptId, orderLineId } = await partlyReceived('82', '4');
    const id = await saveCount(expectedReceiptId, [{ orderLineId, counted: '4' }]);

    const draft = await readGoodsReceipt(readerAtDesk(), id);

    expect(draft.lines[0]?.expectedQuantity).toEqual(pieces('4'));
    expect(draft).toMatchObject({
      needsApproval: false,
      lines: [{ toleranceCheck: { result: 'within' } }],
    });
  });

  it('#2107 TC4 needs no approval when all that is missing is kept open, as the confirm', async () => {
    const id = await countOf86('40', { quantity: '46', disposition: 'keep_open' });

    expect(await readGoodsReceipt(readerAtDesk(), id)).toMatchObject({
      needsApproval: false,
      lines: [{ toleranceCheck: { result: 'within' }, needsApproval: false }],
    });
    await expect(confirmCount(id, { granted: withoutApprove })).resolves.toBeDefined();
  });

  it('#2107 TC4 needs an approval when too much is claimed, as the confirm', async () => {
    const id = await countOf86('70', { quantity: '16', disposition: 'claim' });

    expect(await readGoodsReceipt(readerAtDesk(), id)).toMatchObject({
      needsApproval: true,
      lines: [{ toleranceCheck: { result: 'under' }, needsApproval: true }],
    });
    await expect(confirmCount(id, { granted: withoutApprove })).rejects.toMatchObject({
      fields: [
        {
          field: 'lines.0',
          message: expect.stringContaining(purchasingCommandErrors.approvalRequired.message),
        },
      ],
    });
  });

  it('#2107 TC5 judges a receipt confirmed before parts were kept by the rule of today', async () => {
    const id = await readAs(home().user, async (tx) => {
      const writer = homeWriter();
      const { supplierId, itemId, locationId: toLocationId } = parties;
      const purchaseOrderId = await insertOrder(tx, writer, { supplierId });
      const purchaseOrderLineId = await insertOrderLine(tx, writer, { purchaseOrderId, itemId });
      const expectedReceiptId = await insertExpectedReceipt(tx, writer, { supplierId });
      await insertExpectedLine(tx, writer, { expectedReceiptId, purchaseOrderLineId });
      const goodsReceiptId = await insertGoodsReceipt(tx, writer, {
        supplierId,
        expectedReceiptId,
        status: 'confirmed',
        confirmedAt: new Date('2026-12-02T10:00:00.000Z'),
        confirmedOn: '2026-12-02',
      });
      await insertGoodsReceiptLine(tx, writer, {
        goodsReceiptId,
        purchaseOrderLineId,
        toLocationId,
        expectedValue: '40',
        openValue: '100',
        countedValue: '40',
        acceptedValue: '40',
      });
      return goodsReceiptId;
    });

    const receipt = await readGoodsReceipt(readerAtDesk(), id);

    expect(goodsReceiptDetailSchema.safeParse(receipt).success).toBe(true);
    expect(receipt).toMatchObject({
      needsApproval: false,
      lines: [{ toleranceCheck: { openQuantity: { value: '100' }, result: 'within' } }],
    });
  });
});
