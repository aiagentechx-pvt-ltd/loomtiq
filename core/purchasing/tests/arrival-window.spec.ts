import { addDays } from '../application/arrival-window';

describe('plain date arithmetic', () => {
  it('#11 TC3 moves a date by whole days across a month and a year', () => {
    expect(addDays('2026-12-10', 6)).toBe('2026-12-16');
    expect(addDays('2026-12-28', 6)).toBe('2027-01-03');
    expect(addDays('2026-12-10', 0)).toBe('2026-12-10');
    expect(addDays('2028-02-27', 3)).toBe('2028-03-01');
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
