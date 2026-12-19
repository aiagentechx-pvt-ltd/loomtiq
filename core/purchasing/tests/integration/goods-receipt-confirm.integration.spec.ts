import { eq } from 'drizzle-orm';
import { packageWeightErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { readPurchaseOrder } from '../../application/read-purchase-order';
import { goodsReceipt, goodsReceiptLine, purchaseOrderLine } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import { awaitingQc, FakeInventory } from './fake-inventory';
import { addWeighing, declaredPackageIds, submitWithPackages } from './package-weight-fixture';
import { draftBody, ORDERED_QUANTITIES, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

/** Someone other than the saver, for counts beyond tolerance. */
function approver() {
  const user = home().tenant.users.company[0];
  if (!user) {
    throw new Error('the fixture needs a company user');
  }
  return user;
}

function discrepancy(kind: string, value: string, disposition: string) {
  return {
    kind,
    quantity: { value, unit: 'EA' },
    reasonCode: 'count',
    disposition,
    note: null,
    photoFileIds: [],
  };
}

async function saveDraft(lineIds: string[], lines?: object[]) {
  const at = home();
  const base = draftBody(parties, lineIds);
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    lines
      ? { ...base, lines: lines.map((line, index) => ({ ...base.lines[index], ...line })) }
      : base,
  );
  return saved.data.goodsReceiptId;
}

function confirmBody(id: string, commandId = uuidv7()) {
  return { commandId, businessDate: '2026-12-02', goodsReceiptId: id, expectedVersion: 1 };
}

async function confirm(
  id: string,
  inventory: FakeInventory,
  who: { user?: ReturnType<typeof home>['user']; granted?: readonly string[] } = {},
) {
  const at = home();
  const granted = who.granted ?? ALL_KEYS;
  return executeCommand(
    await callerWith(who.user ?? at.user, granted),
    confirmGoodsReceiptCommand(optionsFor(at, directory, { granted, inventory })),
    confirmBody(id),
  );
}

/** A draft over an expected receipt whose first line declares two packages (item_a-1, item_a-2). */
async function saveDraftWithPackages() {
  const lineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitWithPackages(directory, parties, lineIds);
  const at = home();
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, { expectedReceiptId }),
  );
  const [first, second] = await declaredPackageIds();
  if (!first || !second) {
    throw new Error('the expected receipt needs two packages');
  }
  return { id: saved.data.goodsReceiptId, first, second };
}

function storedReceipt(id: string) {
  return readAs(home().user, async (tx) => ({
    receipt: (await tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, id)))[0],
    lines: await tx
      .select()
      .from(goodsReceiptLine)
      .where(eq(goodsReceiptLine.goodsReceiptId, id))
      .orderBy(goodsReceiptLine.lineNumber),
  }));
}

describe('purchasing goods receipt confirm', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    inventory = new FakeInventory();
  });

  it('PUR-T04 TC4 posts one line per accepted line and confirms with a number', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    const body = confirmBody(id);
    const at = home();
    const result = await executeCommand(
      await callerWith(at.user),
      confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory })),
      body,
    );
    expect(inventory.receiveCalls).toHaveLength(1);
    expect(inventory.receiveCalls[0]).toMatchObject({
      commandId: deriveCommandId(body.commandId, 'receive-stock'),
      businessDate: '2026-12-02',
      sourceDocument: { type: 'goods_receipt', id, code: 'GRN-00001' },
      lines: [
        { quantity: { value: '10', unit: 'EA' }, toLocationId: parties.locationId },
        { quantity: { value: '5', unit: 'KG' } },
      ],
    });
    const { receipt } = await storedReceipt(id);
    expect(receipt).toMatchObject({
      status: 'confirmed',
      number: 'GRN-00001',
      movementId: inventory.results[0]?.movementId,
    });
    expect(receipt?.confirmedAt).toBeInstanceOf(Date);
    expect(result.data).toMatchObject({ status: 'confirmed', movementId: receipt?.movementId });
  });

  it('PUR-T04 TC5 sends the accepted quantity and maps results back by line index', async () => {
    const lineIds = await placeOrder(directory, parties);
    const id = await saveDraft(lineIds, [
      {
        countedQuantity: { value: '0', unit: 'EA' },
        discrepancies: [discrepancy('short', '10', 'accept')],
      },
      {},
    ]);
    inventory.landing = () => awaitingQc;
    await confirm(id, inventory, { user: approver() });
    expect(inventory.receiveCalls[0]?.lines).toHaveLength(1);
    const { lines } = await storedReceipt(id);
    expect(inventory.requestCalls[0]?.sourceDocument?.lineId).toBe(lines[1]?.id);
    const damagedId = await saveDraft(await placeOrder(directory, parties), [
      { discrepancies: [discrepancy('damaged', '2', 'return')] },
    ]);
    await confirm(damagedId, inventory);
    expect(inventory.receiveCalls[1]?.lines[0]?.quantity).toEqual({ value: '8', unit: 'EA' });
  });

  it('#752 TC2 posts the counted quantity for a short claim, and the order line stays open by the shortfall', async () => {
    const lineIds = await placeOrder(directory, parties);
    const id = await saveDraft(lineIds, [
      {
        countedQuantity: { value: '6.5', unit: 'EA' },
        discrepancies: [discrepancy('short', '3.5', 'claim')],
      },
      {},
    ]);
    await confirm(id, inventory, { user: approver() });
    expect(inventory.receiveCalls[0]?.lines[0]?.quantity).toEqual({ value: '6.5', unit: 'EA' });
    const { lines } = await storedReceipt(id);
    expect(lines[0]?.acceptedValue).toBe('6.500000');
    const orderRows = await readAs(home().user, (tx) =>
      tx
        .select()
        .from(purchaseOrderLine)
        .where(eq(purchaseOrderLine.id, lineIds[0] ?? '')),
    );
    const order = await readPurchaseOrder(
      readerFor(home().user, directory),
      orderRows[0]?.purchaseOrderId ?? '',
    );
    expect(order.lines[0]).toMatchObject({
      receivedQuantity: { value: '6.5', unit: 'EA' },
      openQuantity: { value: '3.5', unit: 'EA' },
    });
  });

  it('PUR-T04 TC5 does not call inventory when nothing is accepted', async () => {
    const lineIds = await placeOrder(directory, parties);
    const none = (unit: string, value: string) => ({
      countedQuantity: { value: '0', unit },
      discrepancies: [{ ...discrepancy('short', value, 'accept'), quantity: { value, unit } }],
    });
    const id = await saveDraft(lineIds, [none('EA', '10'), none('KG', '5')]);
    const result = await confirm(id, inventory, { user: approver() });
    expect(inventory.receiveCalls).toHaveLength(0);
    expect(result.data.movementId).toBeNull();
    expect((await storedReceipt(id)).receipt?.status).toBe('confirmed');
  });

  it('PUR-T04 TC6 opens one request for a line that landed on hold', async () => {
    const id = await saveDraft(await placeOrder(directory, parties), [
      { lot: { code: 'LOT-9', attributes: [] } },
      {},
    ]);
    inventory.landing = (index) =>
      index === 0 ? awaitingQc : { status: 'available', statusReason: null };
    const body = confirmBody(id);
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory })),
      body,
    );
    const { lines } = await storedReceipt(id);
    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]).toMatchObject({
      commandId: deriveCommandId(body.commandId, `inspection-request:${lines[0]?.id}`),
      kind: 'incoming',
      source: 'goods_receipt',
      supplierId: parties.supplierId,
      stockKeyId: inventory.results[0]?.lines[0]?.toStockKeyId,
      lot: { lotCode: 'LOT-9', quantity: { value: '10', unit: 'EA' }, units: [] },
    });
  });

  it('#75 TC4 opens a ready request for a line received into a quality location', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    inventory.landing = () => awaitingQc;
    await confirm(id, inventory);
    expect(inventory.requestStates.length).toBeGreaterThan(0);
    expect(inventory.requestStates.every((state) => state === 'ready')).toBe(true);
  });

  it('PUR-T04 TC6 derives the lot code from the number when there is no lot text', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    inventory.landing = (index) =>
      index === 0 ? awaitingQc : { status: 'available', statusReason: null };
    await confirm(id, inventory);
    expect(inventory.requestCalls[0]?.lot.lotCode).toBe('GRN-00001-1');
  });

  it('PUR-T04 TC7 leaves nothing behind when the receive port fails', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    const before = await leftBehind(home().user);
    inventory.failReceive = true;
    await expect(confirm(id, inventory)).rejects.toThrow('receive port failed');
    expect(await leftBehind(home().user)).toEqual(before);
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });
    inventory.failReceive = false;
    await confirm(id, inventory);
    expect((await storedReceipt(id)).receipt?.number).toBe('GRN-00001');
  });

  it('PUR-T04 TC8 undoes the posting when the request port fails afterwards', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    const before = await leftBehind(home().user);
    inventory.landing = () => awaitingQc;
    inventory.failRequest = true;
    await expect(confirm(id, inventory)).rejects.toThrow('request port failed');
    expect(inventory.receiveCalls).toHaveLength(1);
    expect(await leftBehind(home().user)).toEqual(before);
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });
  });

  it('PUR-T04 TC9 confirms once when the same command is sent again', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    inventory.landing = () => awaitingQc;
    const body = confirmBody(id);
    const at = home();
    const caller = await callerWith(at.user);
    const command = confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory }));
    const first = await executeCommand(caller, command, body);
    expect(await executeCommand(caller, command, body)).toEqual(first);
    expect(inventory.receiveCalls).toHaveLength(1);
    expect(inventory.requestCalls).toHaveLength(2);
    await expect(
      executeCommand(caller, command, { ...body, businessDate: '2026-12-03' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('PUR-T04 TC11 asks for approval beyond tolerance, from someone other than the saver', async () => {
    const lineIds = await placeOrder(directory, parties);
    const over = [
      {
        countedQuantity: { value: '11', unit: 'EA' },
        discrepancies: [discrepancy('excess', '1', 'accept')],
      },
    ];
    const id = await saveDraft(lineIds, over);
    const withoutApprove = ALL_KEYS.filter((key) => !key.endsWith('goods-receipt.approve'));
    await expect(confirm(id, inventory, { granted: withoutApprove })).rejects.toMatchObject({
      fields: [{ message: purchasingCommandErrors.approvalRequired.message }],
    });
    await expect(confirm(id, inventory)).rejects.toMatchObject({
      fields: [{ message: purchasingCommandErrors.samePersonApproval.message }],
    });
    await confirm(id, inventory, { user: approver() });
    expect((await storedReceipt(id)).receipt?.status).toBe('confirmed');
  });

  it('PUR-T04 TC12 blocks a difference nobody explained and a closed order line', async () => {
    const lineIds = await placeOrder(directory, parties);
    const small = await saveDraft(lineIds, [{ countedQuantity: { value: '10.2', unit: 'EA' } }]);
    await expect(confirm(small, inventory)).rejects.toMatchObject({
      fields: [{ field: 'lines.0.discrepancies' }],
    });
    const wrongKind = await saveDraft(lineIds, [
      {
        countedQuantity: { value: '9', unit: 'EA' },
        discrepancies: [discrepancy('damaged', '1', 'return')],
      },
    ]);
    await expect(confirm(wrongKind, inventory)).rejects.toMatchObject({
      fields: [{ field: 'lines.0.discrepancies' }],
    });
    const clean = await saveDraft(lineIds);
    await readAs(home().user, (tx) =>
      tx
        .update(purchaseOrderLine)
        .set({ status: 'closed' })
        .where(eq(purchaseOrderLine.id, lineIds[0] ?? '')),
    );
    await expect(confirm(clean, inventory)).rejects.toMatchObject({
      fields: [{ message: purchasingCommandErrors.purchaseOrderLineClosed.message }],
    });
  });

  it('PUR-T04 TC13 discards a draft, but not a confirmed receipt, and checks the cancel key', async () => {
    const lineIds = await placeOrder(directory, parties);
    const at = home();
    const discard = (id: string, granted: readonly string[] = ALL_KEYS) =>
      callerWith(at.user, granted).then((caller) =>
        executeCommand(caller, discardGoodsReceiptDraftCommand(optionsFor(at, directory)), {
          commandId: uuidv7(),
          goodsReceiptId: id,
          expectedVersion: 1,
          reason: 'Counted twice',
        }),
      );
    const draft = await saveDraft(lineIds);
    await expect(discard(draft, ['purchasing.goods-receipt.save'])).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    expect((await discard(draft)).data.status).toBe('discarded');
    const done = await saveDraft(lineIds);
    await confirm(done, inventory);
    await expect(discard(done)).rejects.toMatchObject({ code: 'WRITE-001' });
  });

  it('RCV-T07 TC1 refuses a package weighed under tolerance with no reason, naming it, and numbers nothing', async () => {
    const { id, first } = await saveDraftWithPackages();
    await addWeighing(id, first, { result: 'under', grossWeightValue: '9' });

    await expect(confirm(id, inventory)).rejects.toMatchObject({
      refusalCode: packageWeightErrors.reasonMissing.code,
      fields: [{ field: 'packages', message: expect.stringContaining('item_a-1') }],
    });

    expect(inventory.receiveCalls).toHaveLength(0);
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });

    await addWeighing(id, first, {
      result: 'under',
      grossWeightValue: '9',
      reasonCode: 'moisture',
    });
    await confirm(id, inventory);
    expect((await storedReceipt(id)).receipt?.number).toBe('GRN-00001');
  });

  it('RCV-T07 TC2 confirms once the package is weighed again with a reason, posting what an unweighed receipt posts', async () => {
    const { id, first } = await saveDraftWithPackages();
    await addWeighing(id, first, { result: 'under', grossWeightValue: '9' });
    await addWeighing(id, first, {
      result: 'under',
      grossWeightValue: '9',
      reasonCode: 'moisture',
    });

    const result = await confirm(id, inventory);

    expect(result.data.status).toBe('confirmed');
    expect(inventory.receiveCalls[0]?.lines.map((line) => line.quantity)).toEqual(
      ORDERED_QUANTITIES,
    );
    expect((await storedReceipt(id)).receipt?.number).toBe('GRN-00001');
  });

  it('RCV-T07 TC3 needs no reason once a package beyond tolerance is weighed again within it', async () => {
    const { id, first, second } = await saveDraftWithPackages();
    await addWeighing(id, first, { result: 'over', grossWeightValue: '11' });
    await addWeighing(id, first, { result: 'within' });
    await addWeighing(id, second, { result: 'within' });

    expect((await confirm(id, inventory)).data.status).toBe('confirmed');
  });
});
