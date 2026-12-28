import { slotLateness } from '../domain/slot-lateness';

const slot = { slotDate: '2026-12-08', startTime: '09:00' };

describe('late slots of the dock schedule', () => {
  it.each([
    {
      when: '#2032 TC2 65 minutes after the start',
      clock: { date: '2026-12-08', time: '10:05' },
      late: true,
      lateMinutes: 65,
    },
    {
      when: '#2032 TC2 a minute before the start',
      clock: { date: '2026-12-08', time: '08:59' },
      late: false,
      lateMinutes: null,
    },
    {
      when: '#2032 TC3 at the start',
      clock: { date: '2026-12-08', time: '09:00' },
      late: true,
      lateMinutes: 0,
    },
    {
      when: '#2032 TC4 the day after',
      clock: { date: '2026-12-09', time: '08:00' },
      late: true,
      lateMinutes: null,
    },
    {
      when: '#2032 the day before',
      clock: { date: '2026-12-07', time: '23:59' },
      late: false,
      lateMinutes: null,
    },
  ])('$when: late is $late', ({ clock, late, lateMinutes }) => {
    expect(slotLateness(slot, clock)).toEqual({ late, lateMinutes });
  });

  it('#2032 TC9 calls no slot late when the host gives no clock', () => {
    expect(slotLateness(slot, null)).toEqual({ late: false, lateMinutes: null });
  });
});
