import { saveSupplierWaitingTermsSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { checkedWaitingRate } from '../domain/waiting-terms';

function termsBody(overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    supplierId: uuidv7(),
    expectedVersion: null,
    freeMinutes: 120,
    ratePerHour: { amount: '600.00', currency: 'BDT' },
    ...overrides,
  };
}

describe('supplier waiting terms values', () => {
  it.each([-1, 1441, 1.5])('#118 TC3 refuses %s free minutes', (freeMinutes) => {
    const parsed = saveSupplierWaitingTermsSchema.safeParse(termsBody({ freeMinutes }));
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['freeMinutes']);
  });

  it('#118 TC3 accepts the limits of the free minutes', () => {
    for (const freeMinutes of [0, 1440]) {
      expect(saveSupplierWaitingTermsSchema.safeParse(termsBody({ freeMinutes })).success).toBe(
        true,
      );
    }
  });

  it('#118 TC4 refuses a lower-case currency at the edge and names it in the rate check', () => {
    const rate = { amount: '600.00', currency: 'bdt' };
    const parsed = saveSupplierWaitingTermsSchema.safeParse(termsBody({ ratePerHour: rate }));
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'ratePerHour.currency',
    ]);
    expect(() => checkedWaitingRate(rate)).toThrow(/"600\.00" in "bdt"/);
  });

  it('#118 TC4 refuses 600.001 in BDT, naming the value and the currency', () => {
    expect(() => checkedWaitingRate({ amount: '600.001', currency: 'BDT' })).toThrow(
      /"600\.001" in "BDT"/,
    );
  });

  it('#118 TC5 accepts a zero rate, which means no charge', () => {
    const rate = { amount: '0', currency: 'BDT' };
    expect(saveSupplierWaitingTermsSchema.safeParse(termsBody({ ratePerHour: rate })).success).toBe(
      true,
    );
    expect(checkedWaitingRate(rate)).toEqual({ amount: '0.00', currency: 'BDT' });
  });
});
