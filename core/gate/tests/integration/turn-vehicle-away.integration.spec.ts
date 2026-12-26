import { gateStopErrors } from '@loomtiq/contracts';
import { executeCommand } from '@loomtiq/write';
import { holdVehicleCommand, recordGateInCommand, turnVehicleAwayCommand } from '../../index';
import {
  auditedValues,
  callerWith,
  database,
  ExpectedReceipts,
  home,
  readAs,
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

async function turnAway(body: unknown, granted?: readonly string[]) {
  const caller = await callerWith(home().user, granted);
  return executeCommand(caller, turnVehicleAwayCommand(stopOptionsFor(receipts)), body);
}

async function hold(body: unknown) {
  const caller = await callerWith(home().user);
  return executeCommand(caller, holdVehicleCommand(stopOptionsFor(receipts)), body);
}

describe('turn a vehicle away the moment it arrives', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2000 TC1 records a vehicle nobody expects as turned away, decided at the stop', async () => {
    const turnedAway = await turnAway(stopBody([]));

    const [stop] = await storedStops();
    expect(stop).toMatchObject({
      status: 'turned_away',
      decidedAt: stop?.stoppedAt,
      decidedById: stop?.stoppedById,
      decidedByName: stop?.stoppedByName,
      decisionReasonCode: stop?.reasonCode,
    });
    expect(turnedAway.data.decidedAt).toBe(turnedAway.data.stoppedAt);
    expect(await storedStopLinks()).toEqual([]);
    const audit = await auditedValues(home().user, turnedAway.data.gateStopId);
    expect(audit.get('status')).toBe('turned_away');
    expect(audit.get('decided_at')).toBe(turnedAway.data.decidedAt);
  });

  it('#2000 TC2 lets an expected receipt that was turned away be held afterwards', async () => {
    const id = receipts.add('submitted');
    await turnAway(stopBody([id]));

    expect(await stopOutcome(hold(stopBody([id])))).toBe('held');
  });

  it('#2000 TC3 refuses an expected receipt that is on a held vehicle', async () => {
    const id = receipts.add('submitted');
    await hold(stopBody([id]));

    expect(await stopOutcome(turnAway(stopBody([receipts.add('submitted'), id])))).toBe(
      gateStopErrors.expectedReceiptHeld.code,
    );
    expect((await storedStops()).map((stop) => stop.status)).toEqual(['held']);
  });

  it('#2000 TC4 refuses a reason that needs a note without one', async () => {
    expect(await stopOutcome(turnAway(stopBody([], { reasonCode: REASON_WITH_NOTE })))).toBe(
      gateStopErrors.stopNoteRequired.code,
    );
    expect(await storedStops()).toEqual([]);
  });

  it('#2000 TC5 leaves the expected receipt submitted, and a gate-in can name it', async () => {
    const id = receipts.add('submitted');
    await turnAway(stopBody([id]));

    const found = await readAs(home().user, (tx) => receipts.lookup(tx, [id]));
    expect(found.get(id)?.status).toBe('submitted');
    const { reasonCode: _reasonCode, ...gateIn } = stopBody([id]);
    const recorded = await executeCommand(
      await callerWith(home().user),
      recordGateInCommand(stopOptionsFor(receipts)),
      gateIn,
    );
    expect(recorded.data.gateOutAt).toBeNull();
  });

  it('#2000 TC6 refuses a guard who may only hold a vehicle', async () => {
    await expect(turnAway(stopBody([]), ['gate.stop.save'])).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });

  it('#2000 TC7 keeps one stop when the same command is sent again', async () => {
    const body = stopBody([receipts.add('submitted')]);

    const first = await turnAway(body);
    const retry = await turnAway(body);

    expect(retry.data).toEqual(first.data);
    expect(await storedStops()).toHaveLength(1);
  });
});
