import { addDaysToBusinessDate } from '@loomtiq/periods';

describe('plain date arithmetic', () => {
  it('#11 TC3 moves a date by whole days across a month and a year', () => {
    expect(addDaysToBusinessDate('2026-12-10', 6)).toBe('2026-12-16');
    expect(addDaysToBusinessDate('2026-12-28', 6)).toBe('2027-01-03');
    expect(addDaysToBusinessDate('2026-12-10', 0)).toBe('2026-12-10');
    expect(addDaysToBusinessDate('2028-02-27', 3)).toBe('2028-03-01');
    expect(addDaysToBusinessDate('2026-02-27', 3)).toBe('2026-03-02');
    expect(addDaysToBusinessDate('2026-03-01', -1)).toBe('2026-02-28');
  });
});
