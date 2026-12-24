import { asc, eq, inArray } from 'drizzle-orm';
import {
  documentNumberErrors,
  packageWeightErrors,
  purchasingCommandErrors,
  receivedUnitErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  recordReceivedUnitCommand,
  saveExpectedReceiptCommand,
  saveGoodsReceiptDraftCommand,
  submitExpectedReceiptCommand,
} from '../../index';
import { readPurchaseOrder } from '../../application/read-purchase-order';
import { expectedReceiptUnit } from '../../infra/declared-package-schema';
import { goodsReceipt, purchaseOrderLine } from '../../infra/schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  HOST_BUSINESS_DATE,
  leftBehind,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import { awaitingQc, FakeInventory } from './fake-inventory';
import { insertGoodsReceipt } from './purchasing-fixtures';
import { addWeighing, declaredPackageIds, submitWithPackages } from './package-weight-fixture';
import {
  countedLines,
  draftBody,
  ORDERED_QUANTITIES,
  placeOrder,
  SMALL_DECLARATION,
  storedReceipt,
  submitExpected,
  type Parties,
} from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

/** One day after `HOST_BUSINESS_DATE`, the date the drafts are saved on. */
const DAY_AFTER_SAVE = '2026-12-03';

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

function confirmBody(id: string, commandId = uuidv7(), expectedVersion = 1) {
  return { commandId, businessDate: '2026-12-02', goodsReceiptId: id, expectedVersion };
}

async function confirm(
  id: string,
  inventory: FakeInventory,
  overrides: {
    user?: ReturnType<typeof home>['user'];
    granted?: readonly string[];
    version?: number;
    commandId?: string;
    /** The host's date while the receipt is confirmed; the fixture's date when left out. */
    businessDateOf?: (branchId: string) => Promise<string>;
  } = {},
) {
  const at = home();
  const granted = overrides.granted ?? ALL_KEYS;
  const options = optionsFor(at, directory, { granted, inventory });
  return executeCommand(
    await callerWith(overrides.user ?? at.user, granted),
    confirmGoodsReceiptCommand(
      overrides.businessDateOf ? { ...options, businessDateOf: overrides.businessDateOf } : options,
    ),
    confirmBody(id, overrides.commandId, overrides.version),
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

  it('#370 TC3 refuses to confirm a receipt whose number another receipt holds, and leaves it a draft', async () => {
    const at = home();
    await readAs(at.user, (tx) =>
      insertGoodsReceipt(
        tx,
        { tenant: at.tenant, branchId: at.branch.id },
        { number: 'GRN-00001' },
      ),
    );
    const id = await saveDraft(await placeOrder(directory, parties));
    await expect(confirm(id, inventory)).rejects.toMatchObject({
      refusalCode: documentNumberErrors.numberTaken.code,
      fields: [{ field: 'number', message: expect.stringContaining('goods_receipt GRN-00001') }],
    });
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });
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

  it('#1272 TC1 stores and audits the date a receipt is confirmed on, and keeps the date its draft was saved', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    await confirm(id, inventory, { businessDateOf: () => Promise.resolve(DAY_AFTER_SAVE) });
    expect((await storedReceipt(id)).receipt).toMatchObject({
      confirmedOn: DAY_AFTER_SAVE,
      businessDate: HOST_BUSINESS_DATE,
    });
    expect(inventory.receiveCalls[0]?.businessDate).toBe(HOST_BUSINESS_DATE);
    expect(await auditedValues(home().user, id, 'confirmed_on')).toEqual([DAY_AFTER_SAVE]);
  });

  it("#1272 TC2 stores the branch's date when it differs from the UTC date of the confirmation", async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    const dates = new Map([[home().branch.id, DAY_AFTER_SAVE]]);
    await confirm(id, inventory, {
      businessDateOf: (branchId) => Promise.resolve(dates.get(branchId) ?? HOST_BUSINESS_DATE),
    });
    const { receipt } = await storedReceipt(id);
    // The instant comes from the real clock, so its UTC date is never the fixed date in the past.
    expect(receipt?.confirmedAt).toBeInstanceOf(Date);
    expect(receipt?.confirmedAt?.toISOString().slice(0, 10)).not.toBe(DAY_AFTER_SAVE);
    expect(receipt?.confirmedOn).toBe(DAY_AFTER_SAVE);
  });

  it('#1272 TC3 stores no confirmation date on a discarded draft', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      discardGoodsReceiptDraftCommand(optionsFor(at, directory)),
      { commandId: uuidv7(), goodsReceiptId: id, expectedVersion: 1, reason: 'Counted twice' },
    );
    expect((await storedReceipt(id)).receipt).toMatchObject({
      status: 'discarded',
      confirmedOn: null,
    });
  });

  it('#1272 TC4 keeps the stored date when the same confirm is sent again on a later day', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    const commandId = uuidv7();
    await confirm(id, inventory, { commandId });
    await confirm(id, inventory, {
      commandId,
      businessDateOf: () => Promise.resolve(DAY_AFTER_SAVE),
    });
    expect((await storedReceipt(id)).receipt?.confirmedOn).toBe(HOST_BUSINESS_DATE);
  });

  it('#1272 TC5 refuses a confirm when the host gives no business date, and leaves the receipt a draft', async () => {
    const id = await saveDraft(await placeOrder(directory, parties));
    const before = await leftBehind(home().user);
    const at = home();
    const { businessDateOf: _none, ...withoutDate } = optionsFor(at, directory, { inventory });
    await expect(
      executeCommand(
        await callerWith(at.user),
        confirmGoodsReceiptCommand(withoutDate),
        confirmBody(id),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'businessDate' }] });
    expect(inventory.receiveCalls).toHaveLength(0);
    expect(await leftBehind(at.user)).toEqual(before);
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });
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

const PALLET = { code: 'PAL-1', typeKey: 'pallet' };
const SUPPLIER_LENGTH = { code: 'actual_length', value: '10', unit: 'MTR', source: 'supplier' };
const MEASURED_LENGTH = { code: 'actual_length', value: '9.5', unit: 'MTR', source: 'measured' };

/** Three cartons of 5, 3 and 2 EA declared on the first line of an expected receipt, which a draft counts at 10 EA and 5 KG. */
async function saveDraftWithCartons(lineOverrides: object[] = []) {
  const lineIds = await placeOrder(directory, parties);
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const cartons = [5, 3, 2].map((quantity) => ({
    label: `CARTON-${quantity}`,
    typeKey: 'carton',
    quantity: { value: String(quantity), unit: 'EA' },
    lotCode: null,
    netWeight: null,
    grossWeight: null,
    attributes: [SUPPLIER_LENGTH],
  }));
  const expected = await executeCommand(caller, saveExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    supplierId: parties.supplierId,
    expectedArrivalDate: '2026-12-05',
    expectedReceiptId: null,
    expectedVersion: null,
    replaces: null,
    source: null,
    supplierDocumentRef: null,
    vehicleRef: null,
    lines: lineIds.map((purchaseOrderLineId, index) => ({
      purchaseOrderLineId,
      quantity: ORDERED_QUANTITIES[index],
      supplierLotCode: null,
      units: index === 0 ? cartons : [],
    })),
  });
  const { expectedReceiptId } = expected.data;
  await executeCommand(caller, submitExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    expectedReceiptId,
    expectedVersion: 1,
  });
  const base = draftBody(parties, lineIds, { expectedReceiptId });
  const saved = await executeCommand(caller, saveGoodsReceiptDraftCommand(options), {
    ...base,
    lines: base.lines.map((line, index) => ({ ...line, ...lineOverrides[index] })),
  });
  return { id: saved.data.goodsReceiptId, lineIds, packageIds: await declaredPackageIds() };
}

/** The package codes loomtiq made for these packages, in the order the ids are given. */
async function packageCodesOf(packageIds: string[]): Promise<string[]> {
  const rows = await readAs(home().user, (tx) =>
    tx
      .select({ id: expectedReceiptUnit.id, packageCode: expectedReceiptUnit.packageCode })
      .from(expectedReceiptUnit)
      .where(inArray(expectedReceiptUnit.id, packageIds))
      .orderBy(asc(expectedReceiptUnit.id)),
  );
  return packageIds.map((packageId) => rows.find(({ id }) => id === packageId)?.packageCode ?? '');
}

/**
 * A draft linked to another expected receipt (or none) after its units were scanned, counting what that
 * receipt declares. A save refuses that change now (#887), but a draft from before may still hold it,
 * so the link is set directly and the counts are saved the usual way.
 */
async function relinkDraft(
  draft: { id: string; lineIds: string[] },
  link: { expectedReceiptId: string | null; counted: typeof ORDERED_QUANTITIES },
) {
  const at = home();
  await readAs(at.user, (tx) =>
    tx
      .update(goodsReceipt)
      .set({ expectedReceiptId: link.expectedReceiptId })
      .where(eq(goodsReceipt.id, draft.id)),
  );
  await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, draft.lineIds, {
      goodsReceiptId: draft.id,
      expectedVersion: 1,
      expectedReceiptId: link.expectedReceiptId,
      lines: countedLines(parties, draft.lineIds, link.counted),
    }),
  );
}

async function scanCarton(goodsReceiptId: string, packageId: string | undefined) {
  const at = home();
  await executeCommand(
    await callerWith(at.user),
    recordReceivedUnitCommand(optionsFor(at, directory)),
    {
      commandId: uuidv7(),
      businessDate: HOST_BUSINESS_DATE,
      goodsReceiptId,
      packageId: packageId ?? '',
      attributes: [MEASURED_LENGTH],
      pallet: PALLET,
    },
  );
}

/** The request keys expected for the receive lines at these positions, in stock key id order. */
function heldKeysOf(inventory: FakeInventory, indexes: number[]) {
  const sent = inventory.receiveCalls[0]?.lines ?? [];
  return indexes
    .map((index) => ({
      stockKeyId: inventory.results[0]?.lines[index]?.toStockKeyId,
      handlingUnitCode: sent[index]?.handlingUnit?.code,
      quantity: sent[index]?.quantity,
    }))
    .sort((left, right) => String(left.stockKeyId).localeCompare(String(right.stockKeyId)));
}

describe('purchasing goods receipt confirm with received units', () => {
  let inventory: FakeInventory;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    inventory = new FakeInventory();
  });

  it('PUR-FA06 TC1 posts each scanned unit as its own handling unit on its pallet with the supplier and measured values', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }

    await confirm(id, inventory);

    const [call] = inventory.receiveCalls;
    expect(call?.lines.map((line) => line.quantity)).toEqual([
      { value: '5', unit: 'EA' },
      { value: '3', unit: 'EA' },
      { value: '2', unit: 'EA' },
      { value: '5', unit: 'KG' },
    ]);
    expect(inventory.handlingUnitsSent).toHaveLength(3);
    for (const unit of inventory.handlingUnitsSent) {
      expect(unit).toMatchObject({
        typeKey: 'carton',
        parent: PALLET,
        attributes: [SUPPLIER_LENGTH, MEASURED_LENGTH],
      });
    }
    expect(inventory.handlingUnitsSent.map((unit) => unit.code)).toEqual(
      await packageCodesOf(packageIds),
    );
    expect(call?.lines[3]?.handlingUnit).toBeUndefined();
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'confirmed' });
  });

  it('PUR-FA06 TC2 posts a line without units as before and still opens the single request of a held line without units', async () => {
    const shortInspect = {
      countedQuantity: { value: '4.9', unit: 'KG' },
      discrepancies: [
        { ...discrepancy('short', '0.1', 'inspect'), quantity: { value: '0.1', unit: 'KG' } },
      ],
    };
    const { id, packageIds } = await saveDraftWithCartons([{}, shortInspect]);
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }

    await confirm(id, inventory, { user: approver() });

    const [call] = inventory.receiveCalls;
    expect(call?.lines).toHaveLength(4);
    expect(call?.lines[3]).toMatchObject({
      quantity: { value: '4.9', unit: 'KG' },
      holdForInspection: true,
    });
    expect(call?.lines[3]?.handlingUnit).toBeUndefined();
    const { lines } = await storedReceipt(id);
    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]?.sourceDocument?.lineId).toBe(lines[1]?.id);
  });

  it('PUR-FA06 TC4 refuses units that total less than the accepted quantity, naming both figures, and posts and numbers nothing', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    await scanCarton(id, packageIds[0]);
    await scanCarton(id, packageIds[1]);
    const before = await leftBehind(home().user);

    await expect(confirm(id, inventory)).rejects.toMatchObject({
      refusalCode: receivedUnitErrors.receivedUnitsDoNotAddUp.code,
      fields: [{ message: expect.stringMatching(/line 1, scanned 8, accepted 10/) }],
    });

    expect(inventory.receiveCalls).toHaveLength(0);
    expect(await leftBehind(home().user)).toEqual(before);
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });
  });

  it('PUR-FA06 TC4 refuses units that total more than the accepted quantity', async () => {
    const damaged = { discrepancies: [discrepancy('damaged', '1', 'return')] };
    const { id, packageIds } = await saveDraftWithCartons([damaged]);
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }

    await expect(confirm(id, inventory, { user: approver() })).rejects.toMatchObject({
      refusalCode: receivedUnitErrors.receivedUnitsDoNotAddUp.code,
      fields: [{ message: expect.stringMatching(/line 1, scanned 10, accepted 9/) }],
    });

    expect(inventory.receiveCalls).toHaveLength(0);
  });

  it.each([
    [
      'no longer names an expected receipt',
      async () => ({ expectedReceiptId: null, counted: ORDERED_QUANTITIES }),
    ],
    [
      'was linked to another expected receipt',
      async (lineIds: string[]) => ({
        expectedReceiptId: await submitExpected(directory, parties, {
          lineIds,
          arrival: '2026-12-06',
        }),
        counted: SMALL_DECLARATION,
      }),
    ],
  ])(
    'PUR-FA06 TC9 refuses a confirm when the draft %s, naming the package, and posts nothing',
    async (_case, newLink) => {
      const draft = await saveDraftWithCartons();
      await scanCarton(draft.id, draft.packageIds[0]);
      await relinkDraft(draft, await newLink(draft.lineIds));

      await expect(
        confirm(draft.id, inventory, { version: 2, user: approver() }),
      ).rejects.toMatchObject({
        refusalCode: receivedUnitErrors.receivedUnitWithoutLine.code,
        fields: [{ message: expect.stringMatching(/CARTON-\d/) }],
      });

      expect(inventory.receiveCalls).toHaveLength(0);
      expect((await storedReceipt(draft.id)).receipt).toMatchObject({
        status: 'draft',
        number: null,
      });
    },
  );

  it('QUA-U6 TC1 opens one request with every unit as a stock key when a short marked inspect holds the line', async () => {
    const shortInspect = { discrepancies: [discrepancy('short', '1', 'inspect')] };
    const { id, packageIds } = await saveDraftWithCartons([shortInspect]);
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }

    await confirm(id, inventory, { user: approver() });

    const [call] = inventory.receiveCalls;
    expect(call?.lines.slice(0, 3).map((line) => line.holdForInspection)).toEqual([
      true,
      true,
      true,
    ]);
    const { lines } = await storedReceipt(id);
    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]).toMatchObject({
      stockKeyId: null,
      lot: { quantity: { value: '10', unit: 'EA' } },
      sourceDocument: { lineId: lines[0]?.id },
      stockKeys: heldKeysOf(inventory, [0, 1, 2]),
    });
    expect(inventory.requestCalls[0]?.stockKeys).toHaveLength(3);
  });

  it('QUA-U6 TC2 opens the same request when the item policy holds every unit without a flag', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }
    inventory.landing = (index) =>
      index < 3 ? awaitingQc : { status: 'available', statusReason: null };

    await confirm(id, inventory);

    expect(inventory.receiveCalls[0]?.lines[0]).not.toHaveProperty('holdForInspection');
    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]).toMatchObject({
      stockKeyId: null,
      lot: { quantity: { value: '10', unit: 'EA' } },
      stockKeys: heldKeysOf(inventory, [0, 1, 2]),
    });
    expect(inventory.requestCalls[0]?.stockKeys).toHaveLength(3);
  });

  it('QUA-U6 TC3 opens one request, for the held line only, when the other line is available', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }
    inventory.landing = (index) =>
      index < 3 ? awaitingQc : { status: 'available', statusReason: null };

    await confirm(id, inventory);

    const { lines } = await storedReceipt(id);
    expect(inventory.receiveCalls[0]?.lines).toHaveLength(4);
    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]?.sourceDocument?.lineId).toBe(lines[0]?.id);
  });

  it('QUA-U6 TC3 opens one request for each held line, one of units and one without', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }
    inventory.landing = () => awaitingQc;

    await confirm(id, inventory);

    const { lines } = await storedReceipt(id);
    const [ofUnits, ofLine] = inventory.requestCalls;
    expect(inventory.requestCalls).toHaveLength(2);
    expect(ofUnits).toMatchObject({ stockKeyId: null, sourceDocument: { lineId: lines[0]?.id } });
    expect(ofUnits?.stockKeys).toEqual(heldKeysOf(inventory, [0, 1, 2]));
    expect(ofLine).toMatchObject({ stockKeys: [], sourceDocument: { lineId: lines[1]?.id } });
    expect(ofLine?.stockKeyId).toEqual(expect.any(String));
    expect(ofLine?.commandId).not.toBe(ofUnits?.commandId);
  });

  it('QUA-U6 TC5 covers only the held units, with their quantities added, when some land available', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }
    inventory.landing = (index) =>
      index === 0 || index === 2 ? awaitingQc : { status: 'available', statusReason: null };

    await confirm(id, inventory);

    expect(inventory.requestCalls).toHaveLength(1);
    expect(inventory.requestCalls[0]?.lot.quantity).toEqual({ value: '7', unit: 'EA' });
    expect(inventory.requestCalls[0]?.stockKeys).toEqual(heldKeysOf(inventory, [0, 2]));
    expect(inventory.requestCalls[0]?.stockKeys).toHaveLength(2);
  });

  it('QUA-U6 TC6 refuses the confirm and leaves the receipt a draft with nothing behind when the request port fails', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }
    inventory.landing = (index) =>
      index < 3 ? awaitingQc : { status: 'available', statusReason: null };
    inventory.failRequest = true;
    const before = await leftBehind(home().user);

    await expect(confirm(id, inventory)).rejects.toThrow('request port failed');

    expect(inventory.receiveCalls).toHaveLength(1);
    expect(await leftBehind(home().user)).toEqual(before);
    expect((await storedReceipt(id)).receipt).toMatchObject({ status: 'draft', number: null });
  });

  it('QUA-U6 TC7 returns the stored result and sends neither nested command again when the confirm is sent twice', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    for (const packageId of packageIds) {
      await scanCarton(id, packageId);
    }
    inventory.landing = (index) =>
      index < 3 ? awaitingQc : { status: 'available', statusReason: null };
    const body = confirmBody(id);
    const at = home();
    const caller = await callerWith(at.user);
    const command = confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory }));

    const first = await executeCommand(caller, command, body);
    expect(await executeCommand(caller, command, body)).toEqual(first);

    expect(inventory.receiveCalls).toHaveLength(1);
    expect(inventory.requestCalls).toHaveLength(1);
  });

  it('PUR-FA06 TC8 posts a unit recorded after the draft was saved and checks the total with it', async () => {
    const { id, packageIds } = await saveDraftWithCartons();
    await scanCarton(id, packageIds[0]);
    await scanCarton(id, packageIds[1]);
    await expect(confirm(id, inventory)).rejects.toMatchObject({
      refusalCode: receivedUnitErrors.receivedUnitsDoNotAddUp.code,
    });

    await scanCarton(id, packageIds[2]);
    await confirm(id, inventory);

    expect(inventory.handlingUnitsSent).toHaveLength(3);
    expect((await storedReceipt(id)).receipt).toMatchObject({
      status: 'confirmed',
      number: 'GRN-00001',
    });
  });
});
