import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  saveGoodsReceiptDraftCommand,
  saveSupplierWaitingTermsCommand,
} from '../../index';
import { goodsReceiptWaitingCharge } from '../../infra/schema';
import {
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
} from './command-fixture';
import { FakeGate } from './fake-gate';
import { FakeInventory } from './fake-inventory';
import { insertUnloadingEvent } from './purchasing-fixtures';
import {
  draftBody,
  ORDERED_QUANTITIES,
  placeOrder,
  submitExpected,
  type Parties,
} from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const GATE_IN = '2026-12-07T08:00:00Z';

/** A clock time on the day of the visit, in UTC. */
function instant(time: string): Date {
  return new Date(`2026-12-07T${time}:00Z`);
}

function termsBody(overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    supplierId: parties.supplierId,
    expectedVersion: null,
    freeMinutes: 120,
    ratePerHour: { amount: '600.00', currency: 'BDT' },
    ...overrides,
  };
}

async function saveTerms(overrides = {}) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveSupplierWaitingTermsCommand(optionsFor(at, directory)),
    termsBody(overrides),
  );
}

/** A draft receipt for a new order, tied to an expected receipt unless `expected` is false. */
async function saveDraft(
  expected = true,
): Promise<{ goodsReceiptId: string; expectedId: string | null }> {
  const at = home();
  const lineIds = await placeOrder(directory, parties);
  const expectedId = expected
    ? await submitExpected(directory, parties, {
        lineIds,
        arrival: '2026-12-07',
        quantities: ORDERED_QUANTITIES,
      })
    : null;
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, { expectedReceiptId: expectedId }),
  );
  return { goodsReceiptId: saved.data.goodsReceiptId, expectedId };
}

/** Timer events as the clerk would leave them: a start and a completion a minute later. */
async function unload(goodsReceiptId: string, startTime: string): Promise<void> {
  const at = home();
  const writer = { tenant: at.tenant, branchId: at.branch.id };
  const start = instant(startTime);
  await readAs(at.user, async (tx) => {
    await insertUnloadingEvent(tx, writer, { goodsReceiptId, action: 'start', at: start });
    await insertUnloadingEvent(tx, writer, {
      goodsReceiptId,
      action: 'complete',
      at: new Date(start.getTime() + 60_000),
    });
  });
}

function visitOf(gate: FakeGate, expectedReceiptIds: string[]): string {
  const gateVisitId = uuidv7();
  gate.addVisit({
    gateVisitId,
    gateInAt: new Date(GATE_IN),
    gateOutAt: null,
    expectedReceiptIds,
  });
  return gateVisitId;
}

function confirmBody(goodsReceiptId: string, commandId = uuidv7()) {
  return { commandId, businessDate: '2026-12-07', goodsReceiptId, expectedVersion: 1 };
}

async function confirm(
  goodsReceiptId: string,
  ports: { gate: FakeGate; inventory?: FakeInventory },
  commandId = uuidv7(),
) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    confirmGoodsReceiptCommand(
      optionsFor(at, directory, {
        gate: ports.gate,
        inventory: ports.inventory ?? new FakeInventory(),
      }),
    ),
    confirmBody(goodsReceiptId, commandId),
  );
}

function storedCharges() {
  return readAs(home().user, (tx) => tx.select().from(goodsReceiptWaitingCharge));
}

describe('purchasing waiting charge at confirm', () => {
  let gate: FakeGate;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    gate = new FakeGate();
  });

  it('#120 TC1 records 9000 seconds waited, 30 chargeable minutes and 300.00 BDT', async () => {
    await saveTerms();
    const { goodsReceiptId, expectedId } = await saveDraft();
    const gateVisitId = visitOf(gate, [expectedId ?? '']);
    await unload(goodsReceiptId, '10:30');
    const confirmed = await confirm(goodsReceiptId, { gate });
    expect(confirmed.data.status).toBe('confirmed');
    const [charge, ...others] = await storedCharges();
    expect(others).toHaveLength(0);
    expect(charge).toMatchObject({
      goodsReceiptId,
      gateVisitId,
      gateInAt: new Date(GATE_IN),
      unloadingStartedAt: instant('10:30'),
      waitingSeconds: 9000,
      freeMinutes: 120,
      chargeableMinutes: 30,
      rateAmount: '600.0000',
      rateCurrency: 'BDT',
      amountAmount: '300.0000',
      amountCurrency: 'BDT',
    });
    expect(await auditedValues(home().user, charge?.id ?? '', 'amount_amount')).toEqual(['300.00']);
  });

  it('#120 TC2 records a zero charge when unloading starts inside the free time', async () => {
    await saveTerms();
    const { goodsReceiptId, expectedId } = await saveDraft();
    visitOf(gate, [expectedId ?? '']);
    await unload(goodsReceiptId, '09:30');
    await confirm(goodsReceiptId, { gate });
    const [charge] = await storedCharges();
    expect(charge).toMatchObject({
      waitingSeconds: 5400,
      chargeableMinutes: 0,
      amountAmount: '0.0000',
      amountCurrency: 'BDT',
    });
  });

  it('#120 TC3 records nothing for a receipt with no expected receipt, and still confirms', async () => {
    await saveTerms();
    const { goodsReceiptId } = await saveDraft(false);
    await unload(goodsReceiptId, '10:30');
    const confirmed = await confirm(goodsReceiptId, { gate });
    expect(confirmed.data.status).toBe('confirmed');
    expect(await storedCharges()).toHaveLength(0);
  });

  it('#120 TC4 records nothing when the expected receipt has no gate visit, and still confirms', async () => {
    await saveTerms();
    const { goodsReceiptId } = await saveDraft();
    await unload(goodsReceiptId, '10:30');
    const confirmed = await confirm(goodsReceiptId, { gate });
    expect(confirmed.data.status).toBe('confirmed');
    expect(await storedCharges()).toHaveLength(0);
  });

  it('#120 TC5 records nothing when the supplier has no waiting terms, and still confirms', async () => {
    const { goodsReceiptId, expectedId } = await saveDraft();
    visitOf(gate, [expectedId ?? '']);
    await unload(goodsReceiptId, '10:30');
    const confirmed = await confirm(goodsReceiptId, { gate });
    expect(confirmed.data.status).toBe('confirmed');
    expect(await storedCharges()).toHaveLength(0);
  });

  it('#120 TC6 records nothing when the unloading timer never started, and still confirms', async () => {
    await saveTerms();
    const { goodsReceiptId, expectedId } = await saveDraft();
    visitOf(gate, [expectedId ?? '']);
    const confirmed = await confirm(goodsReceiptId, { gate });
    expect(confirmed.data.status).toBe('confirmed');
    expect(await storedCharges()).toHaveLength(0);
  });

  it('#120 TC7 charges a visit once, from the earliest start of its receipts', async () => {
    await saveTerms();
    const first = await saveDraft();
    const second = await saveDraft();
    visitOf(gate, [first.expectedId ?? '', second.expectedId ?? '']);
    await unload(first.goodsReceiptId, '12:00');
    await unload(second.goodsReceiptId, '10:30');
    await confirm(first.goodsReceiptId, { gate });
    const [charge] = await storedCharges();
    expect(charge).toMatchObject({
      goodsReceiptId: first.goodsReceiptId,
      unloadingStartedAt: instant('10:30'),
      chargeableMinutes: 30,
      amountAmount: '300.0000',
    });
    const confirmedSecond = await confirm(second.goodsReceiptId, { gate });
    expect(confirmedSecond.data.status).toBe('confirmed');
    expect(await storedCharges()).toHaveLength(1);
  });

  it('#120 TC8 leaves no charge when inventory refuses the posting', async () => {
    await saveTerms();
    const { goodsReceiptId, expectedId } = await saveDraft();
    visitOf(gate, [expectedId ?? '']);
    await unload(goodsReceiptId, '10:30');
    const inventory = new FakeInventory();
    inventory.failReceive = true;
    await expect(confirm(goodsReceiptId, { gate, inventory })).rejects.toThrow();
    expect(await storedCharges()).toHaveLength(0);
  });

  it('#120 TC9 leaves one charge when the same confirm is sent again', async () => {
    await saveTerms();
    const { goodsReceiptId, expectedId } = await saveDraft();
    visitOf(gate, [expectedId ?? '']);
    await unload(goodsReceiptId, '10:30');
    const commandId = uuidv7();
    const first = await confirm(goodsReceiptId, { gate }, commandId);
    const replay = await confirm(goodsReceiptId, { gate }, commandId);
    expect(replay.data).toEqual(first.data);
    expect(await storedCharges()).toHaveLength(1);
  });

  it('#120 TC10 keeps the recorded charge when the terms change later', async () => {
    await saveTerms();
    const { goodsReceiptId, expectedId } = await saveDraft();
    visitOf(gate, [expectedId ?? '']);
    await unload(goodsReceiptId, '10:30');
    await confirm(goodsReceiptId, { gate });
    await saveTerms({
      expectedVersion: 1,
      freeMinutes: 0,
      ratePerHour: { amount: '900.00', currency: 'BDT' },
    });
    const [charge] = await storedCharges();
    expect(charge).toMatchObject({
      freeMinutes: 120,
      rateAmount: '600.0000',
      chargeableMinutes: 30,
      amountAmount: '300.0000',
    });
  });
});
