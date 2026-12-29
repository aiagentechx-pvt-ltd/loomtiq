import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { saveSupplierWaitingTermsCommand } from '../../index';
import { goodsReceipt, goodsReceiptWaitingCharge } from '../../infra/schema';
import {
  auditedValues,
  callerWith,
  createSeries,
  database,
  home,
  HOST_BUSINESS_DATE,
  leftBehind,
  readAs,
} from './command-fixture';
import { FakeGate } from './fake-gate';
import { FakeInventory } from './fake-inventory';
import {
  confirmCount,
  declareDelivery,
  hostOptions,
  parties,
  progressOf,
  saveCount,
  type Declared,
} from './parts-desk';
import {
  insertGoodsReceipt,
  insertGoodsReceiptLine,
  insertUnloadingEvent,
} from './purchasing-fixtures';
import { storedReceipt } from './receiving-fixture';

function homeWriter() {
  return { tenant: home().tenant, branchId: home().branch.id };
}

/** A delivery of 86 whose first draft counts 82 and keeps 4 open. */
async function firstPart(): Promise<Declared & { goodsReceiptId: string }> {
  const declared = await declareDelivery(['86']);
  const goodsReceiptId = await saveCount(declared.expectedReceiptId, [
    {
      orderLineId: declared.orderLineIds[0] ?? '',
      counted: '82',
      shorts: [{ quantity: '4', disposition: 'keep_open' }],
    },
  ]);
  return { ...declared, goodsReceiptId };
}

/** A draft for the rest of 4, written straight to the tables with 4 as its expected quantity. */
function insertDraftForRest(declared: Declared): Promise<string> {
  return readAs(home().user, async (tx) => {
    const goodsReceiptId = await insertGoodsReceipt(tx, homeWriter(), {
      supplierId: parties.supplierId,
      expectedReceiptId: declared.expectedReceiptId,
    });
    await insertGoodsReceiptLine(tx, homeWriter(), {
      goodsReceiptId,
      purchaseOrderLineId: declared.orderLineIds[0] ?? '',
      expectedValue: '4',
      openValue: '4',
      countedValue: '4',
      acceptedValue: '4',
      toLocationId: parties.locationId,
    });
    return goodsReceiptId;
  });
}

function charges() {
  return readAs(home().user, (tx) => tx.select().from(goodsReceiptWaitingCharge));
}

describe('confirming a part of a delivery', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#2094 TC1 keeps the expected receipt submitted while something is kept open', async () => {
    const { expectedReceiptId, goodsReceiptId } = await firstPart();

    await confirmCount(goodsReceiptId);

    expect(await progressOf(expectedReceiptId)).toEqual({
      status: 'submitted',
      lines: [
        expect.objectContaining({
          received: '82.000000',
          closed: '0.000000',
          stillExpected: '4.000000',
        }),
      ],
    });
  });

  it('#2094 TC2 receives the delivery when the second part brings the rest', async () => {
    const first = await firstPart();
    await confirmCount(first.goodsReceiptId);

    await confirmCount(await insertDraftForRest(first));

    expect(await progressOf(first.expectedReceiptId)).toEqual({
      status: 'received',
      lines: [expect.objectContaining({ received: '86.000000', stillExpected: '0.000000' })],
    });
  });

  it('#2094 TC3 receives a delivery that comes complete at once', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;

    await confirmCount(await saveCount(expectedReceiptId, [{ orderLineId, counted: '86' }]));

    expect((await progressOf(expectedReceiptId)).status).toBe('received');
  });

  it('#2094 TC4 receives a delivery whose shortage is claimed', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;
    const claimed = [{ quantity: '4', disposition: 'claim' }] as const;

    await confirmCount(
      await saveCount(expectedReceiptId, [{ orderLineId, counted: '82', shorts: claimed }]),
    );

    expect(await progressOf(expectedReceiptId)).toEqual({
      status: 'received',
      lines: [expect.objectContaining({ closed: '4.000000', stillExpected: '0.000000' })],
    });
  });

  it('#2094 TC5 leaves everything as it was when inventory refuses the posting', async () => {
    const { expectedReceiptId, goodsReceiptId } = await firstPart();
    const before = await leftBehind(home().user);
    const inventory = new FakeInventory();
    inventory.failReceive = true;

    await expect(confirmCount(goodsReceiptId, { inventory })).rejects.toThrow('receive port');

    expect(await progressOf(expectedReceiptId)).toEqual({ status: 'submitted', lines: [] });
    expect((await storedReceipt(goodsReceiptId)).receipt).toMatchObject({
      status: 'draft',
      number: null,
    });
    expect(await charges()).toEqual([]);
    expect(await leftBehind(home().user)).toEqual(before);
  });

  it('#2094 TC6 writes the progress once when the same confirm is sent again', async () => {
    const { expectedReceiptId, goodsReceiptId } = await firstPart();
    const commandId = uuidv7();
    const first = await confirmCount(goodsReceiptId, { commandId });
    const progress = await progressOf(expectedReceiptId);

    const again = await confirmCount(goodsReceiptId, { commandId });

    expect(again.data).toEqual(first.data);
    expect(await progressOf(expectedReceiptId)).toEqual(progress);
    expect(progress.lines.map((line) => line.version)).toEqual([1]);
  });

  it('#2094 TC7 writes no progress for a goods receipt without an expected receipt', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;

    await confirmCount(await saveCount(null, [{ orderLineId, counted: '86' }]));

    expect(await progressOf(expectedReceiptId)).toEqual({ status: 'submitted', lines: [] });
  });

  it('#2094 TC8 audits the changed progress and the new status', async () => {
    const first = await firstPart();
    await confirmCount(first.goodsReceiptId);
    await confirmCount(await insertDraftForRest(first));

    const [line] = (await progressOf(first.expectedReceiptId)).lines;
    const audited = (entityId: string, field: string) =>
      auditedValues(home().user, entityId, field);
    expect(await audited(line?.id ?? '', 'still_expected_value')).toEqual(['4.000000', '0.000000']);
    expect((await audited(first.expectedReceiptId, 'status')).at(-1)).toBe('received');
  });

  it('#2094 TC9 charges the wait of the second visit and writes the progress of its part', async () => {
    const caller = await callerWith(home().user);
    await executeCommand(caller, saveSupplierWaitingTermsCommand(hostOptions()), {
      commandId: uuidv7(),
      businessDate: HOST_BUSINESS_DATE,
      supplierId: parties.supplierId,
      expectedVersion: null,
      freeMinutes: 0,
      ratePerHour: { amount: '600.00', currency: 'BDT' },
    });
    const first = await firstPart();
    const confirmOnVisit = async (goodsReceiptId: string, day: string) => {
      const gate = new FakeGate();
      gate.addVisit({
        gateVisitId: uuidv7(),
        gateInAt: new Date(`${day}T08:00:00Z`),
        gateOutAt: null,
        expectedReceiptIds: [first.expectedReceiptId],
      });
      await readAs(home().user, async (tx) => {
        const start = { goodsReceiptId, at: new Date(`${day}T09:00:00Z`) };
        await insertUnloadingEvent(tx, homeWriter(), { ...start, action: 'start' });
        await insertUnloadingEvent(tx, homeWriter(), {
          ...start,
          action: 'complete',
          at: new Date(`${day}T10:00:00Z`),
        });
      });
      await confirmCount(goodsReceiptId, { gate });
    };

    await confirmOnVisit(first.goodsReceiptId, '2026-12-07');
    await confirmOnVisit(await insertDraftForRest(first), '2026-12-09');

    const receipts = await readAs(home().user, (tx) =>
      tx.select({ id: goodsReceipt.id }).from(goodsReceipt),
    );
    expect((await charges()).map((charge) => charge.goodsReceiptId).sort()).toEqual(
      receipts.map((receipt) => receipt.id).sort(),
    );
    expect((await progressOf(first.expectedReceiptId)).status).toBe('received');
  });
});
