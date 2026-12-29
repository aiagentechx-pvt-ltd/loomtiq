import { eq } from 'drizzle-orm';
import { goodsReceiptDetailSchema, waitingStatusPageSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { confirmGoodsReceiptCommand, saveGoodsReceiptDraftCommand } from '../../index';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { readWaitingStatus } from '../../application/read-waiting-status';
import type { PurchasingReadCaller } from '../../application/read-support';
import { expectedReceiptLine } from '../../infra/schema';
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
import { FakeGate } from './fake-gate';
import { FakeInventory } from './fake-inventory';
import {
  insertGoodsReceipt,
  insertLineProgress,
  insertUnloadingEvent,
  insertWaitingTerms,
} from './purchasing-fixtures';
import { draftBody, placeOrder, submitExpected, type Parties } from './receiving-fixture';
import { selectsRunBy } from './select-count';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const GATE_IN = new Date('2026-12-07T08:00:00Z');
const NOW = new Date('2026-12-07T09:00:00Z');

/** A clock time on the day of the visit, in UTC. */
function instant(time: string): Date {
  return new Date(`2026-12-07T${time}:00Z`);
}

/** As the app wires it: the gate gives the newest visit and the list of every visit. */
function readerAt(gate: FakeGate, user = home().user): PurchasingReadCaller {
  const base = readerFor(user, directory);
  const ports = { ...base.ports, ...gate.ports(), ...gate.visitsPorts() };
  return { ...base, ports, now: () => NOW };
}

function statusOf(gate: FakeGate, expectedReceiptIds: string[], user = home().user) {
  return readWaitingStatus(readerAt(gate, user), { expectedReceiptIds });
}

async function saveTerms(freeMinutes = 5): Promise<void> {
  const at = home();
  await readAs(at.user, (tx) =>
    insertWaitingTerms(
      tx,
      { tenant: at.tenant, branchId: at.branch.id },
      { supplierId: parties.supplierId, freeMinutes, rateAmount: '600.00', rateCurrency: 'BDT' },
    ),
  );
}

/** An expected receipt on a visit that came in at 08:00; more ids put them on the same visit. */
async function expectedOnVisit(gate: FakeGate, visitsWith = 0): Promise<string[]> {
  const lineIds = await placeOrder(directory, parties);
  const ids = await Promise.all(
    Array.from({ length: visitsWith + 1 }, () =>
      submitExpected(directory, parties, { lineIds, arrival: '2026-12-07' }),
    ),
  );
  gate.addVisit({
    gateVisitId: uuidv7(),
    gateInAt: GATE_IN,
    gateOutAt: null,
    expectedReceiptIds: ids,
  });
  return ids;
}

async function saveDraft(expectedReceiptId: string): Promise<string> {
  const at = home();
  const lineIds = await placeOrder(directory, parties);
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, { expectedReceiptId }),
  );
  return saved.data.goodsReceiptId;
}

function timerEvent(goodsReceiptId: string, action: 'start' | 'complete', time: string) {
  const at = home();
  return readAs(at.user, (tx) =>
    insertUnloadingEvent(
      tx,
      { tenant: at.tenant, branchId: at.branch.id },
      { goodsReceiptId, action, at: instant(time) },
    ),
  );
}

function startUnloading(goodsReceiptId: string, time: string): Promise<string> {
  return timerEvent(goodsReceiptId, 'start', time);
}

/** Confirm refuses while the timer runs, so a receipt that is confirmed has its unloading completed. */
function completeUnloading(goodsReceiptId: string, time: string): Promise<string> {
  return timerEvent(goodsReceiptId, 'complete', time);
}

/** The gate gives every visit, so that the charge does not take the start of an earlier vehicle. */
async function confirm(goodsReceiptId: string, gate: FakeGate): Promise<void> {
  const at = home();
  const options = optionsFor(at, directory, { gate, inventory: new FakeInventory() });
  await executeCommand(
    await callerWith(at.user),
    confirmGoodsReceiptCommand({ ...options, ports: { ...options.ports, ...gate.visitsPorts() } }),
    { commandId: uuidv7(), businessDate: '2026-12-07', goodsReceiptId, expectedVersion: 1 },
  );
}

/** An expected receipt whose first vehicle came at 06:00 and was unloaded from 06:20, and whose second came at 08:30. */
async function expectedOnSecondVisit(
  gate: FakeGate,
  { firstPartConfirmedAt } = { firstPartConfirmedAt: '07:00' },
): Promise<string> {
  const lineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitExpected(directory, parties, {
    lineIds,
    arrival: '2026-12-07',
  });
  for (const gateIn of ['06:00', '08:30']) {
    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: instant(gateIn),
      gateOutAt: null,
      expectedReceiptIds: [expectedReceiptId],
    });
  }
  await keepRestOpen(expectedReceiptId);
  const firstPart = await receiptOf(expectedReceiptId, {
    status: 'confirmed',
    confirmedAt: instant(firstPartConfirmedAt),
    confirmedOn: '2026-12-07',
  });
  await startUnloading(firstPart, '06:20');
  return expectedReceiptId;
}

/** Stores that a first part left some of every line still expected, so a second one can be saved. */
async function keepRestOpen(expectedReceiptId: string): Promise<void> {
  const at = home();
  const writer = { tenant: at.tenant, branchId: at.branch.id };
  await readAs(at.user, async (tx) => {
    const lines = await tx
      .select()
      .from(expectedReceiptLine)
      .where(eq(expectedReceiptLine.expectedReceiptId, expectedReceiptId));
    for (const line of lines) {
      await insertLineProgress(tx, writer, {
        expectedReceiptId,
        expectedReceiptLineId: line.id,
        unit: line.quantityUnit,
      });
    }
  });
}

/** A goods receipt of the expected receipt, written straight to its table to choose its instants. */
function receiptOf(
  expectedReceiptId: string,
  overrides: Parameters<typeof insertGoodsReceipt>[2] = {},
): Promise<string> {
  const at = home();
  return readAs(at.user, (tx) =>
    insertGoodsReceipt(
      tx,
      { tenant: at.tenant, branchId: at.branch.id },
      { supplierId: parties.supplierId, expectedReceiptId, ...overrides },
    ),
  );
}

async function statusRowOf(gate: FakeGate, expectedReceiptId: string) {
  const { rows } = await statusOf(gate, [expectedReceiptId]);
  return rows[0];
}

/** How many selects the status read runs in its transaction. */
async function selectsOfStatusRead(gate: FakeGate, expectedReceiptIds: string[]): Promise<number> {
  return selectsRunBy((db) => {
    const caller: PurchasingReadCaller = { ...readerAt(gate), db };
    return readWaitingStatus(caller, { expectedReceiptIds });
  });
}

describe('purchasing waiting charge and status reads', () => {
  let gate: FakeGate;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    gate = new FakeGate();
  });

  it('#121 TC1 gives the recorded charge in full on a confirmed goods receipt', async () => {
    await saveTerms(120);
    const [expectedId = ''] = await expectedOnVisit(gate);
    const goodsReceiptId = await saveDraft(expectedId);
    await startUnloading(goodsReceiptId, '10:30');
    await completeUnloading(goodsReceiptId, '11:00');
    await confirm(goodsReceiptId, gate);
    const detail = await readGoodsReceipt(readerAt(gate), goodsReceiptId);
    expect(goodsReceiptDetailSchema.safeParse(detail).success).toBe(true);
    expect(detail.waitingCharge).toMatchObject({
      gateInAt: '2026-12-07T08:00:00.000Z',
      unloadingStartedAt: '2026-12-07T10:30:00.000Z',
      waitingSeconds: 9000,
      freeMinutes: 120,
      chargeableMinutes: 30,
      ratePerHour: { amount: '600.00', currency: 'BDT' },
      amount: { amount: '300.00', currency: 'BDT' },
    });
  });

  it('#121 TC2 gives null on a draft, and on a confirmed receipt that recorded no charge', async () => {
    const [expectedId = ''] = await expectedOnVisit(gate);
    const goodsReceiptId = await saveDraft(expectedId);
    const draft = await readGoodsReceipt(readerAt(gate), goodsReceiptId);
    expect(draft.waitingCharge).toBeNull();
    await confirm(goodsReceiptId, gate);
    const confirmed = await readGoodsReceipt(readerAt(gate), goodsReceiptId);
    expect(confirmed).toMatchObject({ status: 'confirmed', waitingCharge: null });
  });

  it('#121 TC3 counts the wait up to the clock while nobody has started unloading', async () => {
    await saveTerms();
    const [expectedId = ''] = await expectedOnVisit(gate);
    const page = await statusOf(gate, [expectedId]);
    expect(waitingStatusPageSchema.safeParse(page).success).toBe(true);
    expect(page.rows).toEqual([
      {
        expectedReceiptId: expectedId,
        gateVisitId: expect.any(String),
        gateInAt: '2026-12-07T08:00:00.000Z',
        gateOutAt: null,
        asOf: '2026-12-07T09:00:00.000Z',
        phase: 'waiting',
        terms: { freeMinutes: 5, ratePerHour: { amount: '600.00', currency: 'BDT' } },
        waitingSeconds: 3600,
        chargeableMinutes: 55,
        amount: { amount: '550.00', currency: 'BDT' },
        heldStop: null,
      },
    ]);
  });

  it('#2008 TC5 shows the time held before the gate-in, and the same waiting and amount', async () => {
    await saveTerms();
    const gate = new FakeGate();
    const [id = ''] = await expectedOnVisit(gate);
    const letInAtOnce = await statusOf(gate, [id]);
    const gateStopId = uuidv7();
    gate.addVisit({
      gateVisitId: letInAtOnce.rows[0]?.gateVisitId ?? '',
      gateInAt: GATE_IN,
      gateOutAt: null,
      expectedReceiptIds: [id],
      letInFromStop: { gateStopId, reasonCode: 'papers_missing', stoppedAt: instant('07:18') },
    });
    const reader = readerAt(gate);
    const gateStopReasonLabels = new Map([['papers_missing', 'Papers missing']]);

    const held = await readWaitingStatus(
      { ...reader, ports: { ...reader.ports, gateStopReasonLabels } },
      { expectedReceiptIds: [id] },
    );

    expect(held.rows[0]?.heldStop).toEqual({
      gateStopId,
      reasonCode: 'papers_missing',
      reasonLabel: 'Papers missing',
      stoppedAt: instant('07:18').toISOString(),
      heldSeconds: 2520,
    });
    expect(held.rows.map((row) => ({ ...row, heldStop: null }))).toEqual(letInAtOnce.rows);
  });

  it('#121 TC4 freezes the wait at the unloading start', async () => {
    await saveTerms();
    const [expectedId = ''] = await expectedOnVisit(gate);
    await startUnloading(await saveDraft(expectedId), '08:30');
    const [row] = (await statusOf(gate, [expectedId])).rows;
    expect(row).toMatchObject({
      phase: 'unloading',
      waitingSeconds: 1800,
      chargeableMinutes: 25,
      amount: { amount: '250.00', currency: 'BDT' },
    });
  });

  it('#121 TC5 says unloaded once every expected receipt of the visit has a confirmed receipt', async () => {
    await saveTerms();
    const [first = '', second = ''] = await expectedOnVisit(gate, 1);
    const firstReceipt = await saveDraft(first);
    const secondReceipt = await saveDraft(second);
    await confirm(firstReceipt, gate);
    expect((await statusOf(gate, [first])).rows[0]?.phase).toBe('waiting');
    await confirm(secondReceipt, gate);
    const page = await statusOf(gate, [first, second]);
    expect(page.rows.map((row) => row.phase)).toEqual(['unloaded', 'unloaded']);
  });

  it('#121 TC6 gives no terms, no amount and no chargeable minutes when the supplier has no terms', async () => {
    const [expectedId = ''] = await expectedOnVisit(gate);
    const [row] = (await statusOf(gate, [expectedId])).rows;
    expect(row).toMatchObject({
      terms: null,
      amount: null,
      chargeableMinutes: 0,
      waitingSeconds: 3600,
    });
  });

  it('#121 TC7 gives no row for an expected receipt with no visit', async () => {
    const lineIds = await placeOrder(directory, parties);
    const noVisit = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-07' });
    expect((await statusOf(gate, [noVisit])).rows).toEqual([]);
  });

  it('#121 TC9 runs the same number of queries for one id and for several', async () => {
    await saveTerms();
    const ids = await expectedOnVisit(gate, 2);
    const one = await selectsOfStatusRead(gate, ids.slice(0, 1));
    expect(await selectsOfStatusRead(gate, ids)).toBe(one);
  });

  it('#121 TC11 gives no row for an expected receipt outside the caller branches', async () => {
    const [expectedId = ''] = await expectedOnVisit(gate);
    const elsewhere = home().tenant.users.branch[1];
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch user');
    }
    expect((await statusOf(gate, [expectedId], elsewhere)).rows).toEqual([]);
    expect((await statusOf(gate, [expectedId])).rows).toHaveLength(1);
  });

  it('#121 TC12 gives no row and no charge to another tenant', async () => {
    await saveTerms(120);
    const [expectedId = ''] = await expectedOnVisit(gate);
    const goodsReceiptId = await saveDraft(expectedId);
    await startUnloading(goodsReceiptId, '10:30');
    await completeUnloading(goodsReceiptId, '11:00');
    await confirm(goodsReceiptId, gate);
    const stranger = database.fixture.tenants[1]?.users.corporate;
    if (!stranger) {
      throw new Error('the fixture needs a second tenant');
    }
    expect((await statusOf(gate, [expectedId], stranger)).rows).toEqual([]);
    await expect(readGoodsReceipt(readerAt(gate, stranger), goodsReceiptId)).rejects.toMatchObject({
      code: 'WRITE-002',
    });
  });

  it('#2111 TC1 TC4 waits for the second vehicle though the first one was received', async () => {
    const expectedId = await expectedOnSecondVisit(gate);

    expect(await statusRowOf(gate, expectedId)).toMatchObject({
      gateInAt: instant('08:30').toISOString(),
      phase: 'waiting',
      waitingSeconds: 1800,
    });
  });

  it('#2111 TC2 says the second vehicle is unloading, and its waiting ends at that start', async () => {
    const expectedId = await expectedOnSecondVisit(gate);
    await startUnloading(await receiptOf(expectedId), '08:40');

    expect(await statusRowOf(gate, expectedId)).toMatchObject({
      phase: 'unloading',
      waitingSeconds: 600,
    });
  });

  it('#2111 TC3 says the second vehicle is unloaded once its own part is confirmed', async () => {
    const expectedId = await expectedOnSecondVisit(gate);
    const secondPart = await receiptOf(expectedId, {
      status: 'confirmed',
      confirmedAt: instant('08:55'),
      confirmedOn: '2026-12-07',
    });
    await startUnloading(secondPart, '08:40');

    expect(await statusRowOf(gate, expectedId)).toMatchObject({
      phase: 'unloaded',
      waitingSeconds: 600,
    });
  });

  it('#2111 TC5 says the only vehicle is unloaded once its receipt is confirmed', async () => {
    const [expectedId = ''] = await expectedOnVisit(gate);
    const onlyPart = await receiptOf(expectedId, {
      status: 'confirmed',
      confirmedAt: instant('08:50'),
      confirmedOn: '2026-12-07',
    });
    await startUnloading(onlyPart, '08:30');

    expect(await statusRowOf(gate, expectedId)).toMatchObject({
      phase: 'unloaded',
      waitingSeconds: 1800,
    });
  });

  it('#2111 TC6 ignores an unloading start from before the gate-in', async () => {
    const [expectedId = ''] = await expectedOnVisit(gate);
    await startUnloading(await receiptOf(expectedId), '07:50');

    expect(await statusRowOf(gate, expectedId)).toMatchObject({
      phase: 'waiting',
      waitingSeconds: 3600,
    });
  });

  it('#2272 TC1 waits for the second vehicle though the first part is confirmed after it came in', async () => {
    const expectedId = await expectedOnSecondVisit(gate, { firstPartConfirmedAt: '08:45' });

    expect(await statusRowOf(gate, expectedId)).toMatchObject({
      phase: 'waiting',
      waitingSeconds: 1800,
    });
  });

  it('#2272 TC2 says the second vehicle is unloaded once its own part is confirmed too', async () => {
    const expectedId = await expectedOnSecondVisit(gate, { firstPartConfirmedAt: '08:45' });
    const secondPart = await receiptOf(expectedId, {
      status: 'confirmed',
      confirmedAt: instant('08:55'),
      confirmedOn: '2026-12-07',
    });
    await startUnloading(secondPart, '08:40');

    expect(await statusRowOf(gate, expectedId)).toMatchObject({ phase: 'unloaded' });
  });

  it('#2272 TC3 says an only vehicle is unloaded though its timer started before the gate-in', async () => {
    const [expectedId = ''] = await expectedOnVisit(gate);
    const onlyPart = await receiptOf(expectedId, {
      status: 'confirmed',
      confirmedAt: instant('08:50'),
      confirmedOn: '2026-12-07',
    });
    await startUnloading(onlyPart, '07:50');

    expect(await statusRowOf(gate, expectedId)).toMatchObject({ phase: 'unloaded' });
  });

  it('#2272 TC4 counts a late confirmation when the host gives only the newest visit', async () => {
    const expectedId = await expectedOnSecondVisit(gate, { firstPartConfirmedAt: '08:45' });
    const reader = readerAt(gate);
    const ports = { ...reader.ports, findGateVisitsOfReceipts: undefined };

    const { rows } = await readWaitingStatus(
      { ...reader, ports },
      { expectedReceiptIds: [expectedId] },
    );

    expect(rows[0]).toMatchObject({ phase: 'unloaded' });
  });

  it('#2111 TC7 ends the waiting at the start that the confirm charges', async () => {
    await saveTerms();
    const expectedId = await expectedOnSecondVisit(gate);
    const goodsReceiptId = await saveDraft(expectedId);
    await startUnloading(goodsReceiptId, '08:40');
    await completeUnloading(goodsReceiptId, '08:45');
    const status = await statusRowOf(gate, expectedId);

    await confirm(goodsReceiptId, gate);

    const { waitingCharge } = await readGoodsReceipt(readerAt(gate), goodsReceiptId);
    expect(waitingCharge).toMatchObject({
      unloadingStartedAt: instant('08:40').toISOString(),
      waitingSeconds: status?.waitingSeconds,
      amount: status?.amount,
    });
  });
});
