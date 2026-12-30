import { supplierQualityPeriodOf } from '../domain/supplier-quality-period';

describe('the months the supplier figures cover', () => {
  it.each([
    ['2026-12-31', { months: 1, startsOn: '2026-12-01', previousStartsOn: '2026-11-01' }],
    ['2027-01-15', { months: 3, startsOn: '2026-11-01', previousStartsOn: '2026-08-01' }],
    ['2027-01-01', { months: 12, startsOn: '2026-02-01', previousStartsOn: '2025-02-01' }],
  ])('#1792 covers whole months up to the one of %s, and as many before', (today, period) => {
    expect(supplierQualityPeriodOf(period.months, today)).toEqual(period);
  });
});
