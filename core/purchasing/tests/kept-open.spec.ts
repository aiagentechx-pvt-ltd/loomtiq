import { keepOpenBeyondShortage, keptOpenQuantity } from '../domain/kept-open';

function short(quantity: string, disposition: string) {
  return { kind: 'short', quantity, disposition };
}

describe('the quantity a line keeps open', () => {
  it('#2095 TC6 adds up only what is kept open', () => {
    expect(
      keptOpenQuantity([
        short('1.5', 'keep_open'),
        short('9', 'claim'),
        short('2.25', 'keep_open'),
      ]),
    ).toBe('3.75');
    expect(keptOpenQuantity([])).toBe('0');
  });

  it.each([
    { name: 'all that is missing', expected: '86', counted: '82', kept: ['4'], beyond: null },
    { name: 'less than is missing', expected: '86', counted: '80', kept: ['4'], beyond: null },
    { name: 'more than is missing', expected: '4', counted: '0', kept: ['5'], beyond: 0 },
    { name: 'too much in two decisions', expected: '4', counted: '0', kept: ['3', '2'], beyond: 1 },
    { name: 'something on an excess count', expected: '4', counted: '6', kept: ['1'], beyond: 0 },
  ])('#2095 TC5 TC6 judges a line that keeps open $name', ({ expected, counted, kept, beyond }) => {
    const discrepancies = kept.map((quantity) => short(quantity, 'keep_open'));

    expect(keepOpenBeyondShortage({ expected, counted, discrepancies })).toBe(beyond);
  });

  it('#2095 TC7 does not judge a shortage that is not kept open', () => {
    const discrepancies = [short('9', 'claim')];

    expect(keepOpenBeyondShortage({ expected: '4', counted: '0', discrepancies })).toBeNull();
  });
});
