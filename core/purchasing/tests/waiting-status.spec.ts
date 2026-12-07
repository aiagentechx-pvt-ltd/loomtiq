import { waitingPhase } from '../domain/waiting-charge';
import { readWaitingStatus } from '../application/read-waiting-status';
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
});
