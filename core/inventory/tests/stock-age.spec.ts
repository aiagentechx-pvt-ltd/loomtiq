import { daysSince, packagesByBand } from '../domain/stock-age';

const bands = [
  { label: '0–30 days', firstDay: 0, lastDay: 30 },
  { label: 'Over 30 days', firstDay: 31, lastDay: null },
];

describe('the age of stock', () => {
  it('#1785 TC1 puts a package in the band of its age, on the first and the last day too', () => {
    const packagesOfAges = [
      { ageDays: 0, packages: 2 },
      { ageDays: 30, packages: 3 },
      { ageDays: 31, packages: 4 },
      { ageDays: 4000, packages: 1 },
    ];

    expect(packagesByBand(bands, packagesOfAges).map(({ packages }) => packages)).toEqual([5, 5]);
  });

  it('#1785 TC1 gives a band without packages, with nothing in it', () => {
    expect(packagesByBand(bands, [])).toEqual(bands.map((band) => ({ ...band, packages: 0 })));
  });

  it('#1785 TC1 counts the days to today, and none for a day after today', () => {
    expect(daysSince('2026-11-30', '2026-12-03')).toBe(3);
    expect(daysSince('2026-12-04', '2026-12-03')).toBe(0);
  });
});
