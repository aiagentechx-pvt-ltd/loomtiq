import fc from 'fast-check';
import type { WaitingTerms } from '@loomtiq/contracts';
import { firstUnloadingStart, waitingCharge, waitingSeconds } from '../domain/waiting-charge';
import type { UnloadingFact } from '../domain/unloading-state';

const SECONDS_PER_MINUTE = 60;

function termsOf(freeMinutes: number, amount: string, currency = 'BDT'): WaitingTerms {
  return { freeMinutes, ratePerHour: { amount, currency } };
}

function at(hour: number, minute: number): Date {
  return new Date(Date.UTC(2026, 11, 7, hour, minute));
}

describe('waiting charge', () => {
  it('#119 TC1 charges the minutes beyond the free time at the hourly rate', () => {
    const seconds = waitingSeconds(at(8, 0), at(10, 30));
    expect(seconds).toBe(9000);
    expect(waitingCharge(seconds, termsOf(120, '600.00'))).toEqual({
      chargeableMinutes: 30,
      amount: { amount: '300.00', currency: 'BDT' },
    });
  });

  it('#119 TC2 charges nothing when the wait equals the free time', () => {
    expect(waitingCharge(120 * SECONDS_PER_MINUTE, termsOf(120, '600.00'))).toEqual({
      chargeableMinutes: 0,
      amount: { amount: '0.00', currency: 'BDT' },
    });
  });

  it('#119 TC3 drops the seconds of a part minute', () => {
    const seconds = 140 * SECONDS_PER_MINUTE + 59;
    expect(waitingCharge(seconds, termsOf(120, '600.00'))).toEqual({
      chargeableMinutes: 20,
      amount: { amount: '200.00', currency: 'BDT' },
    });
  });

  it.each([
    [7, '11.67'],
    [1, '1.67'],
  ])('#119 TC4 rounds %s minutes at 100.00 per hour to %s once, half-up', (minutes, amount) => {
    const result = waitingCharge(minutes * SECONDS_PER_MINUTE, termsOf(0, '100.00'));
    expect(result.amount).toEqual({ amount, currency: 'BDT' });
  });

  it('#119 TC4b rounds to whole units in a currency with no decimals', () => {
    const result = waitingCharge(7 * SECONDS_PER_MINUTE, termsOf(0, '100', 'JPY'));
    expect(result.amount).toEqual({ amount: '12', currency: 'JPY' });
  });

  it('#119 TC5 gives zero waiting when the first start is before gate-in', () => {
    expect(waitingSeconds(at(10, 30), at(8, 0))).toBe(0);
  });

  it('#119 TC6 gives a zero amount in the rate currency for a zero rate', () => {
    const result = waitingCharge(300 * SECONDS_PER_MINUTE, termsOf(60, '0.00'));
    expect(result.amount).toEqual({ amount: '0.00', currency: 'BDT' });
  });

  it('#119 TC7 takes the earliest start across receipts and ignores pauses and resumes', () => {
    const first: UnloadingFact[] = [
      { action: 'start', at: at(10, 30) },
      { action: 'pause', at: at(10, 40) },
    ];
    const second: UnloadingFact[] = [
      { action: 'resume', at: at(7, 0) },
      { action: 'start', at: at(10, 15) },
    ];
    expect(firstUnloadingStart([first, second])).toEqual(at(10, 15));
    expect(firstUnloadingStart([[{ action: 'pause', at: at(9, 0) }], []])).toBeNull();
  });

  it('#2110 TC6 ignores a later part start and gives the first visit its own first start', () => {
    const firstPart: UnloadingFact[] = [{ action: 'start', at: at(9, 0) }];
    const secondPart: UnloadingFact[] = [
      { action: 'start', at: at(7, 30) },
      { action: 'start', at: at(15, 0) },
    ];
    expect(firstUnloadingStart([firstPart, secondPart], at(8, 0))).toEqual(at(9, 0));
  });

  it('#119 TC8 never charges a negative amount or more minutes than were waited', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 7 * 24 * 3600 }),
        fc.integer({ min: 0, max: 1440 }),
        fc.integer({ min: 0, max: 100_000_00 }),
        (seconds, freeMinutes, rateInCents) => {
          const rate = `${Math.floor(rateInCents / 100)}.${String(rateInCents % 100).padStart(2, '0')}`;
          const result = waitingCharge(seconds, termsOf(freeMinutes, rate));
          expect(Number(result.amount.amount)).toBeGreaterThanOrEqual(0);
          expect(result.chargeableMinutes).toBeLessThanOrEqual(
            Math.floor(seconds / SECONDS_PER_MINUTE),
          );
        },
      ),
    );
  });
});
