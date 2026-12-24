import {
  PeriodError,
  reportWindowsOf,
  weekStartOf,
  weekStartsOf,
  type ReportPeriod,
} from '../src/index';

const window = (from: string, to: string) => ({ from, to });

describe('reportWindowsOf', () => {
  it.each<[ReportPeriod, ReturnType<typeof window>, ReturnType<typeof window>]>([
    ['last_30_days', window('2026-11-25', '2026-12-24'), window('2026-10-26', '2026-11-24')],
    ['this_week', window('2026-12-21', '2026-12-24'), window('2026-12-14', '2026-12-17')],
    ['quarter_to_date', window('2026-10-01', '2026-12-24'), window('2026-07-01', '2026-09-23')],
  ])(
    '#1271 TC1 compares %s on 24 December 2026 with the period before',
    (period, current, previous) => {
      expect(reportWindowsOf(period, '2026-12-24')).toEqual({ current, previous });
    },
  );

  it.each([
    ['2026-09-30', window('2026-04-01', '2026-06-30')],
    ['2026-06-30', window('2026-01-01', '2026-03-31')],
  ])(
    '#1271 TC2 ends the quarter before %s on its last day when it is shorter',
    (date, previous) => {
      expect(reportWindowsOf('quarter_to_date', date).previous).toEqual(previous);
    },
  );

  it.each([
    ['2026-07-01', window('2026-07-01', '2026-07-01'), window('2026-04-01', '2026-04-01')],
    ['2028-02-29', window('2028-01-01', '2028-02-29'), window('2027-10-01', '2027-11-29')],
  ])('#1271 TC1 compares the quarter to %s with as many days', (date, current, previous) => {
    expect(reportWindowsOf('quarter_to_date', date)).toEqual({ current, previous });
  });

  it('#1271 TC1 counts 29 February among the last 30 days', () => {
    expect(reportWindowsOf('last_30_days', '2028-03-01')).toEqual({
      current: window('2028-02-01', '2028-03-01'),
      previous: window('2028-01-02', '2028-01-31'),
    });
  });
});

describe('the weeks of a report', () => {
  it('#1271 TC3 run from the first week of January back into December without a gap', () => {
    expect(weekStartsOf('2027-01-05', 4)).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
    ]);
  });

  it.each([
    ['2026-12-21', 'Monday'],
    ['2026-12-27', 'Sunday'],
  ])('#1271 TC3 start on Monday 21 December for %s, a %s', (date) => {
    expect(weekStartOf(date)).toBe('2026-12-21');
  });
});

describe('an invalid business date', () => {
  it.each([
    ['last_30_days', () => reportWindowsOf('last_30_days', '2026-02-30')],
    ['this_week', () => reportWindowsOf('this_week', '2026-02-30')],
    ['quarter_to_date', () => reportWindowsOf('quarter_to_date', '2026-02-30')],
    ['weekStartOf', () => weekStartOf('2026-12-24T00:00:00Z')],
    ['weekStartsOf', () => weekStartsOf('24-12-2026', 4)],
  ])('#1271 TC4 is refused by %s', (_name, read) => {
    expect(read).toThrow(expect.objectContaining({ code: 'invalid_date' }));
    expect(read).toThrow(PeriodError);
  });
});
