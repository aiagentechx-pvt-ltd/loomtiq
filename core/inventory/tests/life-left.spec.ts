import type { LifeSpan } from '@loomtiq/contracts';
import { isShortLife } from '../domain/life-left';

const TODAY = '2026-12-25';
const YESTERDAY = '2026-12-24';
const THREE_MONTHS: LifeSpan = { amount: 3, unit: 'month' };

describe('short life of a lot', () => {
  it.each([
    { life: 'ten days against three months', expiryDate: '2027-01-04', minimum: THREE_MONTHS },
    { life: 'a day less than the minimum', expiryDate: '2027-03-24', minimum: THREE_MONTHS },
    { life: 'an expired lot without a minimum', expiryDate: YESTERDAY, minimum: null },
  ])('#1551 TC1 $life is short', ({ expiryDate, minimum }) => {
    expect(isShortLife(expiryDate, TODAY, minimum)).toBe(true);
  });

  it.each([
    { life: 'exactly the minimum', expiryDate: '2027-03-25', minimum: THREE_MONTHS },
    { life: 'the last day without a minimum', expiryDate: TODAY, minimum: null },
  ])('#1551 TC1 $life is not short', ({ expiryDate, minimum }) => {
    expect(isShortLife(expiryDate, TODAY, minimum)).toBe(false);
  });
});
