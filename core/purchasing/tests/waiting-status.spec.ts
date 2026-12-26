import { waitingPhase } from '../domain/waiting-charge';
import { readWaitingStatus, waitingStatusOf } from '../application/read-waiting-status';
import type { LetInStop } from '../application/ports';
import type { PurchasingReadCaller } from '../application/read-support';

const FIRST_ID = '0199b2a0-7c31-7abc-8def-00000000000a';
const MAX_IDS = 50;

// Both refusals come before any database use, so the caller needs nothing else.
const callerWithoutClock = {} as PurchasingReadCaller;

function ids(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
  );
}

const GATE_IN = new Date('2026-12-07T08:00:00Z');
const HELD_FOR_42_MINUTES = new Date('2026-12-07T07:18:00Z');
const AFTER_GATE_IN = new Date('2026-12-07T08:00:05Z');

/** The status two hours after the gate-in, for a vehicle let in at once or from a stop. */
function statusLetInFrom(letInFromStop?: LetInStop) {
  return waitingStatusOf({
    expectedReceiptId: FIRST_ID,
    visit: {
      gateVisitId: '0199b2a0-7c31-7abc-8def-000000000101',
      gateInAt: GATE_IN,
      gateOutAt: null,
      expectedReceiptIds: [FIRST_ID],
      letInFromStop,
    },
    terms: { freeMinutes: 60, ratePerHour: { amount: '600.00', currency: 'BDT' } },
    firstStartAt: null,
    everyReceiptConfirmed: false,
    now: new Date('2026-12-07T10:00:00Z'),
    stopReasonLabels: new Map([['papers_missing', 'Papers missing']]),
  });
}

function stoppedAt(at: Date): LetInStop {
  return {
    gateStopId: '0199b2a0-7c31-7abc-8def-000000000201',
    reasonCode: 'papers_missing',
    stoppedAt: at,
  };
}

describe('waiting status', () => {
  it('#121 TC8 refuses 51 ids as a field error', async () => {
    await expect(
      readWaitingStatus(callerWithoutClock, { expectedReceiptIds: ids(MAX_IDS + 1) }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'expectedReceiptIds' })],
    });
  });

  it('#121 TC8 refuses an id that is repeated, and an empty list', async () => {
    await expect(
      readWaitingStatus(callerWithoutClock, { expectedReceiptIds: [FIRST_ID, FIRST_ID] }),
    ).rejects.toMatchObject({
      fields: [expect.objectContaining({ message: 'An expected receipt appears twice.' })],
    });
    await expect(
      readWaitingStatus(callerWithoutClock, { expectedReceiptIds: [] }),
    ).rejects.toMatchObject({ code: 'WRITE-001' });
  });

  it('#121 TC13 refuses the read with a clear error when the host gave no clock', async () => {
    await expect(
      readWaitingStatus(callerWithoutClock, { expectedReceiptIds: FIRST_ID }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'now', message: expect.stringMatching(/clock/i) })],
    });
  });

  it('#121 puts a visit in its phase: unloaded wins, then unloading once a start exists, else waiting', () => {
    const started = new Date('2026-12-07T08:30:00Z');
    expect(waitingPhase(null, false)).toBe('waiting');
    expect(waitingPhase(started, false)).toBe('unloading');
    expect(waitingPhase(started, true)).toBe('unloaded');
    expect(waitingPhase(null, true)).toBe('unloaded');
  });

  it('#2008 TC5 shows the time held at the gate and charges none of it', () => {
    const { heldStop, ...held } = statusLetInFrom(stoppedAt(HELD_FOR_42_MINUTES));
    const letInAtOnce = statusLetInFrom();

    expect(heldStop).toEqual({
      gateStopId: '0199b2a0-7c31-7abc-8def-000000000201',
      reasonCode: 'papers_missing',
      reasonLabel: 'Papers missing',
      stoppedAt: HELD_FOR_42_MINUTES.toISOString(),
      heldSeconds: 2520,
    });
    expect({ ...held, heldStop: null }).toEqual(letInAtOnce);
    expect(held).toMatchObject({ waitingSeconds: 7200, amount: { amount: '600.00' } });
  });

  it('#2008 TC6 shows no held stop for a vehicle let in at once', () => {
    expect(statusLetInFrom().heldStop).toBeNull();
  });

  it('#2008 TC7 shows no time held when the stop is recorded after the gate-in', () => {
    expect(statusLetInFrom(stoppedAt(AFTER_GATE_IN)).heldStop?.heldSeconds).toBe(0);
  });
});
