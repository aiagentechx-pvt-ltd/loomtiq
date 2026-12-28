import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { saveGoodsReceiptDraftCommand, voidExpectedReceiptCommand } from '../../index';
import { callerWith, createSeries, home, readAs } from './command-fixture';
import { insertExpectedReceiptWithLines, insertPart } from './parts-fixture';
import {
  confirmCount,
  declareDelivery,
  hostOptions,
  parties,
  saveCount,
  type CountedLine,
  type Declared,
} from './parts-desk';
import { countedLines, linkSecondDraft, storedReceipt } from './receiving-fixture';

type Shorts = CountedLine['shorts'];

function count(declared: Declared, counted: string, shorts: Shorts = []): Promise<string> {
  const orderLineId = declared.orderLineIds[0] ?? '';
  return saveCount(declared.expectedReceiptId, [{ orderLineId, counted, shorts }]);
}

/** A delivery of 86 with a confirmed part of 82 that kept 4 open. */
async function deliveryWithRest(): Promise<Declared> {
  const declared = await declareDelivery(['86']);
  await confirmCount(await count(declared, '82', [{ quantity: '4', disposition: 'keep_open' }]));
  return declared;
}

async function firstLineOf(goodsReceiptId: string) {
  const { lines } = await storedReceipt(goodsReceiptId);
  return lines[0];
}

function refusalOf(error: { message: string }, field: string) {
  return { fields: [{ field, message: expect.stringContaining(error.message) }] };
}

const nothingLeft = refusalOf(purchasingCommandErrors.nothingStillExpected, 'expectedReceiptId');

describe('a draft against what is still expected', () => {
  beforeEach(async () => {
    await createSeries(home());
  });

  it('#2095 TC1 compares the next part with the rest', async () => {
    const declared = await deliveryWithRest();

    const next = await count(declared, '4');

    expect(await firstLineOf(next)).toMatchObject({
      expectedValue: '4.000000',
      countedValue: '4.000000',
    });
    expect((await confirmCount(next)).data.status).toBe('confirmed');
  });

  it('#2095 TC2 needs a discrepancy when the next part is short of the rest', async () => {
    const next = await count(await deliveryWithRest(), '3');

    await expect(confirmCount(next)).rejects.toMatchObject({
      fields: [{ field: 'lines.0.discrepancies' }],
    });
  });

  it('#2095 TC3 TC7 compares the first part with the declared quantity', async () => {
    const declared = await declareDelivery(['86'], ['100']);

    const first = await count(declared, '80', [{ quantity: '6', disposition: 'claim' }]);

    expect(await firstLineOf(first)).toMatchObject({
      expectedValue: '86.000000',
      openValue: '100.000000',
    });
  });

  it('#2095 TC4 refuses a delivery that is received', async () => {
    const declared = await declareDelivery(['86']);
    await confirmCount(await count(declared, '86'));

    await expect(count(declared, '4')).rejects.toMatchObject(nothingLeft);
  });

  it('#2095 TC4 refuses a delivery confirmed before parts were kept', async () => {
    const at = home();
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    const expected = await readAs(at.user, async (tx) => {
      const inserted = await insertExpectedReceiptWithLines(tx, writer, {
        supplierId: parties.supplierId,
        declared: ['86'],
      });
      await insertPart(tx, writer, {
        expected: inserted,
        lines: [{ line: inserted.lines[0], counted: '82' }],
      });
      return inserted;
    });
    const declared = {
      expectedReceiptId: expected.id,
      orderLineIds: expected.lines.map((line) => line.orderLineId),
    };

    await expect(count(declared, '4')).rejects.toMatchObject(nothingLeft);
  });

  it('#2095 TC5 refuses to keep more open than is missing', async () => {
    const declared = await deliveryWithRest();

    await expect(
      count(declared, '0', [{ quantity: '5', disposition: 'keep_open' }]),
    ).rejects.toMatchObject(
      refusalOf(purchasingCommandErrors.keepOpenBeyondShortage, 'lines.0.discrepancies.0.quantity'),
    );
    await expect(
      count(declared, '0', [{ quantity: '4', disposition: 'keep_open' }]),
    ).resolves.toEqual(expect.any(String));
  });

  it('#2095 TC6 adds up what several discrepancies of a line keep open', async () => {
    const declared = await deliveryWithRest();

    await expect(
      count(declared, '0', [
        { quantity: '3', disposition: 'keep_open' },
        { quantity: '2', disposition: 'keep_open' },
      ]),
    ).rejects.toMatchObject(
      refusalOf(purchasingCommandErrors.keepOpenBeyondShortage, 'lines.0.discrepancies.1.quantity'),
    );
  });

  it('#2095 TC6 adds up what the lots of one order line keep open', async () => {
    const declared = await declareDelivery(['86']);
    const orderLineId = declared.orderLineIds[0] ?? '';
    const secondLotKeeps = (quantity: string) =>
      saveCount(declared.expectedReceiptId, [
        { orderLineId, counted: '43', shorts: [{ quantity: '30', disposition: 'keep_open' }] },
        { orderLineId, counted: '10', shorts: [{ quantity, disposition: 'keep_open' }] },
      ]);

    await expect(secondLotKeeps('4')).rejects.toMatchObject(
      refusalOf(purchasingCommandErrors.keepOpenBeyondShortage, 'lines.1.discrepancies.0.quantity'),
    );
    await expect(secondLotKeeps('3')).resolves.toEqual(expect.any(String));
  });

  it('#2095 TC5 refuses to keep a line open that the delivery does not name', async () => {
    const declared = await declareDelivery(['86']);
    const { orderLineIds: unnamed } = await declareDelivery(['50']);

    await expect(
      saveCount(declared.expectedReceiptId, [
        { orderLineId: declared.orderLineIds[0] ?? '', counted: '86' },
        {
          orderLineId: unnamed[0] ?? '',
          counted: '48',
          shorts: [{ quantity: '2', disposition: 'keep_open' }],
        },
      ]),
    ).rejects.toMatchObject(
      refusalOf(purchasingCommandErrors.keepOpenBeyondShortage, 'lines.1.discrepancies.0.quantity'),
    );
  });

  it('#2095 TC8 refuses a draft on a voided delivery, and the void of one with a part', async () => {
    const voidDelivery = async ({ expectedReceiptId }: Declared) =>
      executeCommand(await callerWith(home().user), voidExpectedReceiptCommand(hostOptions()), {
        commandId: uuidv7(),
        expectedReceiptId,
        expectedVersion: 2,
        reason: 'Sent twice.',
      });
    const voided = await declareDelivery(['86']);
    await voidDelivery(voided);

    await expect(count(voided, '86')).rejects.toMatchObject(
      refusalOf(purchasingCommandErrors.expectedReceiptVoided, 'expectedReceiptId'),
    );
    await expect(voidDelivery(await deliveryWithRest())).rejects.toMatchObject(
      refusalOf(purchasingCommandErrors.expectedReceiptInUse, 'expectedReceiptId'),
    );
  });

  it('#2095 TC9 compares a goods receipt without an expected receipt with the order', async () => {
    const { orderLineIds } = await declareDelivery(['86'], ['100']);

    const saved = await saveCount(null, [{ orderLineId: orderLineIds[0] ?? '', counted: '100' }]);

    expect(await firstLineOf(saved)).toMatchObject({
      expectedValue: '100.000000',
      openValue: '100.000000',
    });
  });

  it('#2095 TC10 refuses to save an old second draft of a received delivery again', async () => {
    const declared = await declareDelivery(['86']);
    await confirmCount(await count(declared, '86'));
    const orderLineId = declared.orderLineIds[0] ?? '';
    const goodsReceiptId = await saveCount(null, [{ orderLineId, counted: '4' }]);
    await linkSecondDraft(goodsReceiptId, declared.expectedReceiptId);

    await expect(
      executeCommand(await callerWith(home().user), saveGoodsReceiptDraftCommand(hostOptions()), {
        commandId: uuidv7(),
        supplierId: parties.supplierId,
        expectedReceiptId: declared.expectedReceiptId,
        deliveryNoteRef: null,
        vehicleRef: null,
        goodsReceiptId,
        expectedVersion: 1,
        lines: countedLines(parties, [orderLineId], [{ value: '4', unit: 'EA' }]),
      }),
    ).rejects.toMatchObject(nothingLeft);
  });
});
