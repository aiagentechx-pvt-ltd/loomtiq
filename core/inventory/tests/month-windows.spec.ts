import { monthWindowsUpTo } from '../domain/month-windows';

describe('the months up to a date', () => {
  it('#1783 TC2 gives whole months over the turn of a year, the oldest first', () => {
    expect(monthWindowsUpTo('2027-02-28', 3)).toEqual([
      { from: '2026-12-01', to: '2026-12-31' },
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-02-01', to: '2027-02-28' },
    ]);
  });
});
