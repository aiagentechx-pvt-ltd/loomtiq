import { gateCommandErrors, gateStopErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, WriteError } from '@loomtiq/write';
import { recordGateInCommand, turnHeldVehicleAwayCommand } from '../../index';
import { gateVisit, gateVisitExpectedReceipt } from '../../infra/schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  database,
  ExpectedReceipts,
  home,
  readAs,
  storeStop,
  storeVisit,
  VEHICLE_REF,
} from './gate-fixture';
import { storedStopLinks, storedStops, stopOptionsFor, stopOutcome } from './stop-fixture';

const receipts = new ExpectedReceipts();
const STOPPED_AT = new Date('2026-12-07T04:30:00.000Z');
const RECORDED = 'recorded';

function gateInBody(expectedReceiptIds: string[], overrides: object) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    vehicleRef: VEHICLE_REF,
    driverName: 'Ravi',
    expectedReceiptIds,
    ...overrides,
  };
}

async function gateIn(body: unknown, keys: readonly string[] = ALL_KEYS) {
  const options = { ...stopOptionsFor(receipts), granted: new Set(keys) };
  return executeCommand(await callerWith(home().user, keys), recordGateInCommand(options), body);
}

/** `recorded`, or the code of the refusal; any other failure is a test failure. */
async function outcomeOf(body: unknown, keys?: readonly string[]): Promise<string> {
  try {
    await gateIn(body, keys);
    return RECORDED;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody().code;
    }
    throw error;
  }
}

const heldStop = (expectedReceiptIds: string[]) =>
  storeStop(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds,
    stoppedAt: STOPPED_AT,
  });

const storedVisits = () => readAs(home().user, (tx) => tx.select().from(gateVisit));

async function receiptIdsOnSite(): Promise<string[]> {
  const links = await readAs(home().user, (tx) => tx.select().from(gateVisitExpectedReceipt));
  return links.filter((link) => link.onSite).map((link) => link.expectedReceiptId);
}

async function expectStillHeld() {
  expect((await storedStops()).map((stop) => stop.status)).toEqual(['held']);
  expect((await storedStopLinks()).every((link) => link.open)).toBe(true);
}

describe('let a held vehicle in', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2002 TC1 lets the vehicle in at the instant of its gate-in', async () => {
    const receiptId = receipts.add('submitted');
    const gateStopId = await heldStop([receiptId]);

    const recorded = await gateIn(gateInBody([receiptId], { gateStopId }));

    const [stop] = await storedStops();
    const [visit] = await storedVisits();
    expect(stop).toMatchObject({
      status: 'let_in',
      decidedByName: home().user.email,
      decidedAt: visit?.gateInAt,
      decisionReasonCode: null,
      decisionNote: null,
    });
    expect(visit?.gateStopId).toBe(gateStopId);
    expect((await storedStopLinks()).map((link) => link.open)).toEqual([false]);
    expect(await receiptIdsOnSite()).toEqual([receiptId]);
    expect((await auditedValues(home().user, gateStopId)).get('status')).toBe('let_in');
    const visitAudit = await auditedValues(home().user, recorded.data.gateVisitId);
    expect(visitAudit.get('gate_stop_id')).toBe(gateStopId);
  });

  it('#2002 TC2 lets the vehicle in with one more expected receipt than it was held with', async () => {
    const [heldWith, added] = [receipts.add('submitted'), receipts.add('submitted')];
    const gateStopId = await heldStop([heldWith]);

    expect(await outcomeOf(gateInBody([heldWith, added], { gateStopId }))).toBe(RECORDED);
    expect((await receiptIdsOnSite()).sort()).toEqual([heldWith, added].sort());
  });

  it('#2002 TC3 lets a vehicle in that was held without an expected receipt', async () => {
    const receiptId = receipts.add('submitted');
    const gateStopId = await heldStop([]);

    expect(await outcomeOf(gateInBody([receiptId], { gateStopId }))).toBe(RECORDED);
    expect(await receiptIdsOnSite()).toEqual([receiptId]);
  });

  it('#2002 TC4 refuses a guard without the right to let a held vehicle in', async () => {
    const receiptId = receipts.add('submitted');
    const gateStopId = await heldStop([receiptId]);

    const outcome = await outcomeOf(gateInBody([receiptId], { gateStopId }), ['gate.visit.save']);

    expect(outcome).toBe(gateStopErrors.gateStopEditRequired.code);
    await expectStillHeld();
  });

  it('#2002 TC6 refuses a vehicle that was turned away already', async () => {
    const receiptId = receipts.add('submitted');
    const gateStopId = await storeStop(home().user, {
      branchId: home().branch.id,
      stoppedAt: STOPPED_AT,
      status: 'turned_away',
    });

    expect(await outcomeOf(gateInBody([receiptId], { gateStopId }))).toBe(
      gateStopErrors.gateStopNotHeld.code,
    );
    expect(await storedVisits()).toEqual([]);
  });

  it('#2002 TC7 keeps the vehicle held when its expected receipt is on site already', async () => {
    const receiptId = receipts.add('submitted');
    const gateStopId = await heldStop([receiptId]);
    await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [receiptId],
      gateInAt: STOPPED_AT,
      vehicleRef: 'TRK-9000',
    });

    expect(await outcomeOf(gateInBody([receiptId], { gateStopId }))).toBe(
      gateCommandErrors.expectedReceiptOnSite.code,
    );
    await expectStillHeld();
  });

  it('#2002 TC8 keeps the vehicle held when its expected receipt was voided meanwhile', async () => {
    const receiptId = receipts.add('submitted');
    const gateStopId = await heldStop([receiptId]);
    receipts.void(receiptId);

    expect(await outcomeOf(gateInBody([receiptId], { gateStopId }))).toBe(
      gateCommandErrors.expectedReceiptNotSubmitted.code,
    );
    await expectStillHeld();
  });

  it('#2002 TC9 keeps the note of the person who let the vehicle in', async () => {
    const gateStopId = await heldStop([]);
    const letInNote = 'The driver brought the invoice';

    await gateIn(gateInBody([receipts.add('submitted')], { gateStopId, letInNote }));

    expect((await storedStops())[0]?.decisionNote).toBe(letInNote);
  });

  it('#2002 TC10 records one visit when the same command is sent again', async () => {
    const gateStopId = await heldStop([]);
    const body = gateInBody([receipts.add('submitted')], { gateStopId });

    const first = await gateIn(body);
    const retry = await gateIn(body);

    expect(retry.data).toEqual(first.data);
    expect(await storedVisits()).toHaveLength(1);
    expect((await storedStops())[0]?.version).toBe(2);
  });

  it('#2001 TC2 refuses to turn away a vehicle that was let in', async () => {
    const gateStopId = await heldStop([]);
    await gateIn(gateInBody([receipts.add('submitted')], { gateStopId }));

    const turnedAway = executeCommand(
      await callerWith(home().user),
      turnHeldVehicleAwayCommand(stopOptionsFor(receipts)),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-07',
        gateStopId,
        reasonCode: 'papers_missing',
      },
    );
    expect(await stopOutcome(turnedAway)).toBe(gateStopErrors.gateStopNotHeld.code);
  });
});
