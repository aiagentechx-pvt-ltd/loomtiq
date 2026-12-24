import { describe, expect, it } from 'vitest';
import { takenAtOf } from './stock-file-draft';

/** The clock of a branch, as the shell gives it. */
function clockOf(timeZone: string) {
  const shown = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return { timeZone, formatTime: (instant: Date | string) => shown.format(new Date(instant)) };
}

describe('the time the stock was read', () => {
  it('#506 TC2 a branch date and time is one instant', () => {
    const takenAt = takenAtOf({ date: '2026-12-01', time: '18:30' }, clockOf('Asia/Kolkata'));

    expect(takenAt).toBe('2026-12-01T13:00:00.000Z');
  });

  it('#506 TC2 a time after the clocks changed that day is not off by the change', () => {
    const clock = clockOf('Europe/Berlin');

    expect(takenAtOf({ date: '2026-03-29', time: '12:00' }, clock)).toBe(
      '2026-03-29T10:00:00.000Z',
    );
    expect(takenAtOf({ date: '2026-10-25', time: '12:00' }, clock)).toBe(
      '2026-10-25T11:00:00.000Z',
    );
  });

  it('#506 TC2 the last hour of a clock-change day is on that day', () => {
    const clock = clockOf('Europe/Berlin');

    expect(takenAtOf({ date: '2026-03-29', time: '23:30' }, clock)).toBe(
      '2026-03-29T21:30:00.000Z',
    );
    expect(takenAtOf({ date: '2026-10-25', time: '23:30' }, clock)).toBe(
      '2026-10-25T22:30:00.000Z',
    );
  });

  it('#506 TC2 a time that comes twice is the earlier one, and a skipped one is no time', () => {
    const clock = clockOf('Europe/Berlin');

    expect(takenAtOf({ date: '2026-10-25', time: '02:30' }, clock)).toBe(
      '2026-10-25T00:30:00.000Z',
    );
    expect(takenAtOf({ date: '2026-03-29', time: '02:30' }, clock)).toBeNull();
  });

  it.each([
    { date: '', time: '18:30' },
    { date: '2026-12-01', time: '' },
    { date: '2026-12-01', time: '24:00' },
    { date: '2026-12-01', time: '6:30' },
  ])('#506 TC2 "$date" and "$time" are not complete', (draft) => {
    expect(takenAtOf(draft, clockOf('UTC'))).toBeNull();
  });
});
