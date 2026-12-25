import { eq } from 'drizzle-orm';
import { expectedReceiptDetailSchema, inboundBoardPageSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  saveExpectedReceiptCommand,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { readInboundBoard } from '../../application/read-board';
import { readExpectedReceipt } from '../../application/read-expected-receipt';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { readPurchaseOrder } from '../../application/read-purchase-order';
import { purchaseOrderLine } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import {
  countedLines,
  draftBody,
  placeOrder,
  SMALL_DECLARATION,
  submitExpected,
  type Parties,
} from './receiving-fixture';

/** The board is read at a business date; this spec does not depend on which. */
const onBusinessDate = () => Promise.resolve('2026-12-10');

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

function short(unit: string, value: string) {
  return {
    kind: 'short',
    quantity: { value, unit },
    reasonCode: 'count',
    disposition: 'accept',
    note: null,
    photoFileIds: [],
  };
}

async function saveDraft(lineIds: string[], overrides: object = {}) {
  const at = home();
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, overrides),
  );
  return saved.data.goodsReceiptId;
}

async function confirmAsApprover(id: string) {
  const at = home();
  const approver = at.tenant.users.company[0];
  if (!approver) {
    throw new Error('the fixture needs a company user');
  }
  await executeCommand(
    await callerWith(approver),
    confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory: new FakeInventory() })),
    { commandId: uuidv7(), businessDate: '2026-12-02', goodsReceiptId: id, expectedVersion: 1 },
  );
}

describe('purchasing reads', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  async function threeStages() {
    const lineIds = await placeOrder(directory, parties);
    const waiting = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-05' });
    const unloading = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-06' });
    const done = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-07' });
    await saveDraft(lineIds, { expectedReceiptId: unloading });
    const confirmed = await saveDraft(lineIds, {
      expectedReceiptId: done,
      lines: countedLines(parties, lineIds, SMALL_DECLARATION),
    });
    await confirmAsApprover(confirmed);
    return { waiting, unloading, done };
  }

  it('PUR-T05 TC1 gives each expected receipt the stage of its goods receipt', async () => {
    const receipts = await threeStages();
    const board = await readInboundBoard(readerFor(home().user, directory, onBusinessDate), {});
    const stages = new Map(board.rows.map((row) => [row.expectedReceiptId, row.stage]));
    expect(stages.get(receipts.waiting)).toBe('expected');
    expect(stages.get(receipts.unloading)).toBe('unloading');
    expect(stages.get(receipts.done)).toBe('confirmed');
    const byStage = await readInboundBoard(readerFor(home().user, directory, onBusinessDate), {
      stage: 'unloading',
    });
    expect(byStage.rows.map((row) => row.expectedReceiptId)).toEqual([receipts.unloading]);
    const byDate = await readInboundBoard(readerFor(home().user, directory, onBusinessDate), {
      arrivalFrom: '2026-12-06',
      arrivalTo: '2026-12-06',
    });
    expect(byDate.rows.map((row) => row.expectedReceiptId)).toEqual([receipts.unloading]);
    const bySupplier = await readInboundBoard(readerFor(home().user, directory, onBusinessDate), {
      supplierId: directory.add('SUP-NONE'),
    });
    expect(bySupplier.rows).toEqual([]);
  });

  it('PUR-T05 TC1 walks every row once with a page size of one', async () => {
    const receipts = await threeStages();
    const seen: string[] = [];
    let token: string | undefined;
    do {
      const page = await readInboundBoard(readerFor(home().user, directory, onBusinessDate), {
        pageSize: 1,
        ...(token ? { pageToken: token } : {}),
      });
      expect(page.rows).toHaveLength(1);
      seen.push(...page.rows.map((row) => row.expectedReceiptId ?? ''));
      token = page.nextPageToken ?? undefined;
    } while (token);
    expect(seen.sort()).toEqual(Object.values(receipts).sort());
  });

  it('PUR-T05 TC2 names suppliers from the port and hides another branch', async () => {
    await threeStages();
    const board = await readInboundBoard(readerFor(home().user, directory, onBusinessDate), {});
    expect(inboundBoardPageSchema.safeParse(board).success).toBe(true);
    expect(board.rows[0]?.supplier).toMatchObject({ id: parties.supplierId, code: 'SUP-1' });
    expect(board.rows[0]).toMatchObject({ lineCount: 2, declaredUnitCount: 0 });
    const elsewhere = home().tenant.users.branch[1];
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch user');
    }
    const hidden = await readInboundBoard(readerFor(elsewhere, directory, onBusinessDate), {});
    expect(hidden.rows).toEqual([]);
  });

  it('PUR-T05 TC3 sums confirmed receipts exactly and ignores drafts', async () => {
    const lineIds = await placeOrder(directory, parties);
    const first = await saveDraft(lineIds, {
      lines: [
        {
          lineId: null,
          purchaseOrderLineId: lineIds[0],
          countedQuantity: { value: '0.1', unit: 'EA' },
          toLocationId: parties.locationId,
          lot: null,
          units: [],
          discrepancies: [short('EA', '9.9')],
        },
      ],
    });
    await confirmAsApprover(first);
    const second = await saveDraft(lineIds, {
      lines: [
        {
          lineId: null,
          purchaseOrderLineId: lineIds[0],
          countedQuantity: { value: '9.9', unit: 'EA' },
          toLocationId: parties.locationId,
          lot: null,
          units: [],
          discrepancies: [],
        },
      ],
    });
    await confirmAsApprover(second);
    await saveDraft(lineIds, { lines: draftBody(parties, lineIds).lines.slice(1) });
    const order = await readPurchaseOrder(
      readerFor(home().user, directory),
      await orderIdOf(lineIds),
    );
    expect(order.lines[0]).toMatchObject({
      receivedQuantity: { value: '10', unit: 'EA' },
      openQuantity: { value: '0', unit: 'EA' },
    });
    expect(order.lines[1]).toMatchObject({
      receivedQuantity: { value: '0', unit: 'KG' },
      openQuantity: { value: '5', unit: 'KG' },
    });
    expect(order.receiptProgress).toBe('partly_received');
  });

  it('PUR-T05 TC4 shows an over-tolerance line and keeps a confirmed receipt stable', async () => {
    const lineIds = await placeOrder(directory, parties);
    const excess = { ...short('EA', '1'), kind: 'excess' };
    const id = await saveDraft(lineIds, {
      lines: [
        {
          lineId: null,
          purchaseOrderLineId: lineIds[0],
          countedQuantity: { value: '11', unit: 'EA' },
          toLocationId: parties.locationId,
          lot: null,
          units: [],
          discrepancies: [excess],
        },
      ],
    });
    const draft = await readGoodsReceipt(readerFor(home().user, directory), id);
    expect(draft.needsApproval).toBe(true);
    expect(draft.lines[0]?.toleranceCheck).toMatchObject({
      result: 'over',
      openQuantity: { value: '10', unit: 'EA' },
    });
    await confirmAsApprover(id);
    await readAs(home().user, (tx) =>
      tx
        .update(purchaseOrderLine)
        .set({ orderedValue: '20' })
        .where(eq(purchaseOrderLine.id, lineIds[0] ?? '')),
    );
    const later = await readGoodsReceipt(readerFor(home().user, directory), id);
    expect(later.lines[0]?.toleranceCheck).toMatchObject({
      result: 'over',
      openQuantity: { value: '10', unit: 'EA' },
    });
    expect(later).toMatchObject({ status: 'confirmed', number: 'GRN-00001' });
  });

  it('PUR-T05 TC5 reads an expected receipt and refuses an unknown id', async () => {
    const lineIds = await placeOrder(directory, parties);
    const expectedId = await submitExpected(directory, parties, {
      lineIds,
      arrival: '2026-12-05',
      quantities: [
        { value: '10', unit: 'EA' },
        { value: '5', unit: 'KG' },
      ],
    });
    const detail = await readExpectedReceipt(readerFor(home().user, directory), expectedId);
    expect(detail).toMatchObject({ status: 'submitted', number: 'ER-00001', replaces: null });
    expect(detail.lines.map((line) => line.quantity)).toEqual([
      { value: '10', unit: 'EA' },
      { value: '5', unit: 'KG' },
    ]);
    expect(detail.lines[0]?.purchaseOrder.number).toBe('PO-00001');
    await expect(
      readGoodsReceipt(readerFor(home().user, directory), uuidv7()),
    ).rejects.toMatchObject({ code: 'WRITE-002', status: 404 });
  });

  it('#1555 TC1 an expected receipt says which of its items are tracked by lot', async () => {
    const lineIds = await placeOrder(directory, parties);
    const expectedId = await submitExpected(directory, parties, {
      lineIds,
      arrival: '2026-12-05',
      quantities: [
        { value: '10', unit: 'EA' },
        { value: '5', unit: 'KG' },
      ],
    });
    const caller = readerFor(home().user, directory);
    const itemsTrackedByLot = vi.fn(() => Promise.resolve(new Map([[parties.itemId, true]])));

    const tracked = await readExpectedReceipt(
      { ...caller, ports: { ...caller.ports, itemsTrackedByLot } },
      expectedId,
    );
    const untracked = await readExpectedReceipt(caller, expectedId);

    expect(tracked.lines.map((line) => line.trackedByLot)).toEqual([true, true]);
    expect(itemsTrackedByLot).toHaveBeenCalledExactlyOnceWith(expect.anything(), [parties.itemId]);
    expect(untracked.lines.map((line) => line.trackedByLot)).toEqual([false, false]);
  });

  it('#37 TC1 returns declared packages with attributes in insert order and parses the detail', async () => {
    const lineIds = await placeOrder(directory, parties);
    const [firstLine, secondLine] = lineIds;
    if (!firstLine || !secondLine) {
      throw new Error('the order needs both lines');
    }
    const at = home();
    const saved = await executeCommand(
      await callerWith(at.user),
      saveExpectedReceiptCommand(optionsFor(at, directory)),
      {
        commandId: uuidv7(),
        expectedReceiptId: null,
        expectedVersion: null,
        supplierId: parties.supplierId,
        expectedArrivalDate: '2026-12-05',
        supplierDocumentRef: null,
        vehicleRef: null,
        replaces: null,
        source: null,
        lines: [
          {
            purchaseOrderLineId: firstLine,
            quantity: { value: '10', unit: 'EA' },
            supplierLotCode: null,
            units: [
              {
                label: 'R-1',
                typeKey: 'roll',
                quantity: { value: '4', unit: 'EA' },
                lotCode: 'LOT-A',
                netWeight: { value: '10', unit: 'KGM' },
                grossWeight: { value: '11', unit: 'KGM' },
                attributes: [
                  { code: 'actual_length', value: '12.5', unit: 'MTR', source: 'supplier' },
                  { code: 'dyed_on', value: '2026-12-01', source: 'supplier' },
                ],
              },
              {
                label: 'R-2',
                typeKey: 'box',
                quantity: { value: '6', unit: 'EA' },
                lotCode: null,
                netWeight: null,
                grossWeight: null,
                attributes: [],
              },
            ],
          },
          {
            purchaseOrderLineId: secondLine,
            quantity: { value: '5', unit: 'KG' },
            supplierLotCode: null,
            units: [],
          },
        ],
      },
    );
    const detail = await readExpectedReceipt(
      readerFor(home().user, directory),
      saved.data.expectedReceiptId,
    );
    expect(expectedReceiptDetailSchema.safeParse(detail).success).toBe(true);
    expect(detail.lines[0]?.units).toEqual([
      {
        unitId: expect.any(String),
        label: 'R-1',
        typeKey: 'roll',
        lotCode: 'LOT-A',
        quantity: { value: '4', unit: 'EA' },
        netWeight: { value: '10', unit: 'KGM' },
        grossWeight: { value: '11', unit: 'KGM' },
        attributes: [
          { code: 'actual_length', value: '12.5', unit: 'MTR', source: 'supplier' },
          { code: 'dyed_on', value: '2026-12-01', source: 'supplier' },
        ],
      },
      {
        unitId: expect.any(String),
        label: 'R-2',
        typeKey: 'box',
        lotCode: null,
        quantity: { value: '6', unit: 'EA' },
        netWeight: null,
        grossWeight: null,
        attributes: [],
      },
    ]);
    expect(detail.lines[1]?.units).toEqual([]);
  });
});

/** The order that owns these lines. */
async function orderIdOf(lineIds: string[]): Promise<string> {
  const rows = await readAs(home().user, (tx) =>
    tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.id, lineIds[0] ?? '')),
  );
  const order = rows[0]?.purchaseOrderId;
  if (!order) {
    throw new Error('the order line was not found');
  }
  return order;
}
