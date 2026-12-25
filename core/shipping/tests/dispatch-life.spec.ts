import type { LifeSpan } from '@loomtiq/contracts';
import { lifeProblemOf } from '../domain/dispatch-life';

const TODAY = '2026-08-31';
const SIX_MONTHS: LifeSpan = { amount: 6, unit: 'month' };
const TEN_DAYS: LifeSpan = { amount: 10, unit: 'day' };

const problemOf = (
  expiryDate: string | null,
  minimums: { item?: LifeSpan; tenant?: LifeSpan } = {},
) =>
  lifeProblemOf(
    { expiryDate, itemMinimum: minimums.item ?? null },
    { day: TODAY, tenantMinimum: minimums.tenant ?? null },
  );

describe('the life left of a lot that is to leave', () => {
  it('#1556 TC5 without a minimum only an expired lot is stopped, and a lot may leave on its last day', () => {
    expect(problemOf('2026-08-30')).toBe('expired');
    expect(problemOf('2026-08-31')).toBeNull();
  });

  it('#1556 TC5 a lot with no expiry date is never stopped', () => {
    expect(problemOf(null, { item: SIX_MONTHS, tenant: SIX_MONTHS })).toBeNull();
  });

  it('#1556 TC2 counts months by the calendar, and exactly the minimum is enough', () => {
    expect(problemOf('2027-02-28', { tenant: SIX_MONTHS })).toBeNull();
    expect(problemOf('2027-02-27', { tenant: SIX_MONTHS })).toBe('life_too_short');
  });

  it("#1556 TC2 the item's own minimum replaces the tenant's, shorter or longer", () => {
    expect(problemOf('2026-09-12', { item: TEN_DAYS, tenant: SIX_MONTHS })).toBeNull();
    expect(problemOf('2026-09-12', { item: SIX_MONTHS, tenant: TEN_DAYS })).toBe('life_too_short');
  });

  it('#1556 TC1 an expired lot is called expired, whatever the minimum', () => {
    expect(problemOf('2026-08-30', { tenant: TEN_DAYS })).toBe('expired');
  });
});
