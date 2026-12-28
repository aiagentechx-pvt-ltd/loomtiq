import {
  findKeptOpenBeyondShortage,
  keptOpenQuantity,
  type CountedLine,
} from '../domain/kept-open';

function countedLine(
  quantities: { expected: string; counted: string },
  discrepancies: readonly { quantity: string; disposition: string }[],
): CountedLine {
  return {
    purchaseOrderLineId: 'order-line',
    expectedValue: quantities.expected,
    countedValue: quantities.counted,
    discrepancies: discrepancies.map(({ quantity, disposition }) => ({
      disposition,
      quantityValue: quantity,
    })),
  };
}

const keptOpen = (quantity: string) => ({ quantity, disposition: 'keep_open' });

describe('the quantity a goods receipt keeps open', () => {
  it.each([
    { name: 'all that is missing', expected: '86', counted: '82', kept: ['4'] },
    { name: 'less than is missing', expected: '86', counted: '80', kept: ['4'] },
    { name: 'nothing', expected: '86', counted: '80', kept: [] },
  ])('#2095 TC5 accepts a line that keeps $name open', ({ kept, ...quantities }) => {
    expect(findKeptOpenBeyondShortage([countedLine(quantities, kept.map(keptOpen))])).toBeNull();
  });

  it.each([
    { name: 'more than is missing', expected: '4', counted: '0', kept: ['5'], place: 0 },
    { name: 'too much in two decisions', expected: '4', counted: '0', kept: ['3', '2'], place: 1 },
    { name: 'something of an excess', expected: '4', counted: '6', kept: ['1'], place: 0 },
  ])('#2095 TC5 TC6 finds a line that keeps $name open', ({ kept, place, ...quantities }) => {
    expect(findKeptOpenBeyondShortage([countedLine(quantities, kept.map(keptOpen))])).toEqual({
      lineIndex: 0,
      discrepancyIndex: place,
    });
  });

  it('#2095 TC7 does not judge a shortage that is claimed', () => {
    const claimed = [{ quantity: '9', disposition: 'claim' }];

    expect(
      findKeptOpenBeyondShortage([countedLine({ expected: '4', counted: '0' }, claimed)]),
    ).toBeNull();
  });

  it('#2095 TC6 judges the lots of one order line together', () => {
    const firstLot = countedLine({ expected: '86', counted: '40' }, [keptOpen('1')]);
    const secondLot = (kept: string) =>
      countedLine({ expected: '86', counted: '42' }, [keptOpen(kept)]);

    expect(findKeptOpenBeyondShortage([firstLot, secondLot('3')])).toBeNull();
    expect(findKeptOpenBeyondShortage([firstLot, secondLot('4')])).toEqual({
      lineIndex: 1,
      discrepancyIndex: 0,
    });
  });

  it('#2095 TC6 judges each order line alone', () => {
    const line = countedLine({ expected: '4', counted: '0' }, [keptOpen('4')]);

    expect(
      findKeptOpenBeyondShortage([line, { ...line, purchaseOrderLineId: 'other-order-line' }]),
    ).toBeNull();
  });

  it('#2096 TC6 adds up only what is kept open', () => {
    const short = (quantity: string, disposition: string) => ({
      kind: 'short',
      quantity,
      disposition,
    });

    expect(
      keptOpenQuantity([
        short('1.5', 'keep_open'),
        short('9', 'claim'),
        short('2.25', 'keep_open'),
      ]),
    ).toBe('3.75');
    expect(keptOpenQuantity([])).toBe('0');
  });
});
