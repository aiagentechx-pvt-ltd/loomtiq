import { gateStopErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { GateController } from '../../api/gate.controller';
import { holdVehicleCommand, turnHeldVehicleAwayCommand } from '../../index';
import {
  auditedValues,
  callerWith,
  catalogue,
  database,
  ExpectedReceipts,
  home,
  storeStop,
} from './gate-fixture';
import {
  REASON_WITH_NOTE,
  stopBody,
  storedStopLinks,
  storedStops,
  stopOptionsFor,
  stopOutcome,
} from './stop-fixture';

const receipts = new ExpectedReceipts();
const STOPPED_AT = new Date('2026-12-07T04:30:00.000Z');

function turnAwayBody(gateStopId: string, overrides: object = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    gateStopId,
    reasonCode: 'papers_missing',
    ...overrides,
  };
}

async function turnAway(body: unknown) {
  const caller = await callerWith(home().user);
  return executeCommand(caller, turnHeldVehicleAwayCommand(stopOptionsFor(receipts)), body);
}

const outcomeOf = (gateStopId: string, overrides?: object) =>
  stopOutcome(turnAway(turnAwayBody(gateStopId, overrides)));

const heldStop = (expectedReceiptIds: string[] = [], branchId = home().branch.id) =>
  storeStop(home().user, { branchId, expectedReceiptIds, stoppedAt: STOPPED_AT });

describe('turn a held vehicle away', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2001 TC1 decides the stop with the person, the server instant and the reason', async () => {
    const id = await heldStop([receipts.add('submitted')]);
    const note = 'The seal number does not match';

    const turnedAway = await turnAway(turnAwayBody(id, { reasonCode: REASON_WITH_NOTE, note }));

    const [stop] = await storedStops();
    expect(stop).toMatchObject({
      status: 'turned_away',
      reasonCode: 'papers_missing',
      stoppedAt: STOPPED_AT,
      decidedByName: home().user.email,
      decisionReasonCode: REASON_WITH_NOTE,
      decisionNote: note,
      version: 2,
    });
    expect(stop?.decidedAt?.toISOString()).toBe(turnedAway.data.decidedAt);
    expect((await storedStopLinks()).map((link) => link.open)).toEqual([false]);
    const audit = await auditedValues(home().user, id);
    expect(audit.get('status')).toBe('turned_away');
    expect(audit.get('decision_reason_code')).toBe(REASON_WITH_NOTE);
    expect(audit.get('decision_note')).toBe(note);
  });

  it('#2001 TC1 decides at the instant of the stop when a faster clock recorded the stop', async () => {
    const aheadOfThisServer = new Date(Date.now() + 60_000);
    const id = await storeStop(home().user, {
      branchId: home().branch.id,
      stoppedAt: aheadOfThisServer,
    });

    const turnedAway = await turnAway(turnAwayBody(id));

    expect(turnedAway.data.decidedAt).toBe(aheadOfThisServer.toISOString());
  });

  it('#2001 TC2 refuses a vehicle that was turned away already', async () => {
    const id = await heldStop();
    await turnAway(turnAwayBody(id));

    expect(await outcomeOf(id)).toBe(gateStopErrors.gateStopNotHeld.code);
  });

  it('#2001 TC3 does not find a stop of another branch, or an unknown one', async () => {
    const elsewhere = await heldStop([], home().otherBranch.id);

    expect([await outcomeOf(elsewhere), await outcomeOf(uuidv7())]).toEqual([
      gateStopErrors.gateStopNotFound.code,
      gateStopErrors.gateStopNotFound.code,
    ]);
    expect((await storedStops()).map((stop) => stop.status)).toEqual(['held']);
  });

  it('#2001 TC4 lets one guard win when two turn the same vehicle away together', async () => {
    const id = await heldStop();

    const outcomes = await Promise.all([outcomeOf(id), outcomeOf(id)]);

    expect(outcomes.sort()).toEqual([gateStopErrors.gateStopNotHeld.code, 'turned_away']);
  });

  it('#2001 TC5 refuses a reason that needs a note without one', async () => {
    const id = await heldStop();

    expect(await outcomeOf(id, { reasonCode: REASON_WITH_NOTE })).toBe(
      gateStopErrors.stopNoteRequired.code,
    );
    expect((await storedStops()).map((stop) => stop.status)).toEqual(['held']);
  });

  it('#2001 TC6 refuses a body that names another stop than the address', async () => {
    const controller = new GateController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: stopOptionsFor(receipts).ports,
    });

    await expect(
      controller.turnHeldVehicleAway({}, uuidv7(), turnAwayBody(uuidv7())),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'gateStopId' }] });
  });

  it('#2001 TC7 lets the expected receipt be held again', async () => {
    const receiptId = receipts.add('submitted');
    await turnAway(turnAwayBody(await heldStop([receiptId])));

    const caller = await callerWith(home().user);
    const hold = holdVehicleCommand(stopOptionsFor(receipts));
    expect(await stopOutcome(executeCommand(caller, hold, stopBody([receiptId])))).toBe('held');
  });
});
