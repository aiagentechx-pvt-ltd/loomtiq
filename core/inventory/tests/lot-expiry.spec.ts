import { expiryOfNewLot } from '../domain/lot-expiry';

const undated = { stated: null, manufactureDate: null, receiptDate: null, shelfLife: null };
const twoYears = { amount: 24, unit: 'month' } as const;

describe('expiry date of a new lot', () => {
  it('#1545 TC1 keeps a stated date whatever the shelf life gives', () => {
    expect(
      expiryOfNewLot({
        stated: '2027-01-31',
        manufactureDate: '2026-12-20',
        receiptDate: '2026-12-25',
        shelfLife: twoYears,
      }),
    ).toEqual({ expiryDate: '2027-01-31', expirySource: 'stated' });
  });

  it('#1545 TC2 adds the shelf life to the manufacture date before the receipt date', () => {
    expect(
      expiryOfNewLot({
        ...undated,
        manufactureDate: '2026-12-20',
        receiptDate: '2026-12-25',
        shelfLife: twoYears,
      }),
    ).toEqual({ expiryDate: '2028-12-20', expirySource: 'from_manufacture' });
  });

  it('#1545 TC2 ends a month too short for the day on its last day', () => {
    expect(
      expiryOfNewLot({
        ...undated,
        manufactureDate: '2026-08-31',
        shelfLife: { amount: 6, unit: 'month' },
      }).expiryDate,
    ).toBe('2027-02-28');
  });

  it('#1545 TC2 counts a shelf life in days', () => {
    expect(
      expiryOfNewLot({
        ...undated,
        manufactureDate: '2026-12-20',
        shelfLife: { amount: 30, unit: 'day' },
      }).expiryDate,
    ).toBe('2027-01-19');
  });

  it.each([
    { name: 'no shelf life', lot: { ...undated, manufactureDate: '2026-12-20' } },
    { name: 'a shelf life but no date', lot: { ...undated, shelfLife: twoYears } },
  ])('#1545 TC2 gives no expiry date with $name', ({ lot }) => {
    expect(expiryOfNewLot(lot)).toEqual({ expiryDate: null, expirySource: null });
  });
});
