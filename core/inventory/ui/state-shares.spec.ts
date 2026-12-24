import type { StockStateLabel, StockSummary } from '@loomtiq/contracts';
import { stateSharesOf } from './state-shares';

const labels: StockStateLabel[] = [
  { key: 'pending', label: 'Quality pending', tone: 'amber', order: 1 },
  { key: 'available', label: 'Available', tone: 'teal', order: 2 },
];

const heldIn = (
  stateKey: string,
  unit: string,
  stockLineCount: number,
): StockSummary['rows'][number] => ({
  stateKey,
  quantity: { value: '10', unit },
  stockLineCount,
});

describe('stateSharesOf', () => {
  it('#1284 TC6 adds the lines of a state over its units and puts the largest state first', () => {
    const summary = {
      rows: [
        heldIn('pending', 'PCE', 27),
        heldIn('available', 'PCE', 300),
        heldIn('available', 'm', 173),
      ],
    };

    expect(stateSharesOf(summary, labels)).toEqual([
      {
        stateKey: 'available',
        label: 'Available',
        tone: 'teal',
        percent: 94.6,
        shownPercent: '94.6',
      },
      {
        stateKey: 'pending',
        label: 'Quality pending',
        tone: 'amber',
        percent: 5.4,
        shownPercent: '5.4',
      },
    ]);
  });

  it('#1284 TC6 rounds the number shown and never lets the percents sum over 100', () => {
    const shares = stateSharesOf(
      { rows: [heldIn('pending', 'PCE', 1), heldIn('available', 'PCE', 2)] },
      labels,
    );

    expect(shares.map(({ shownPercent }) => shownPercent)).toEqual(['66.7', '33.3']);
    expect(shares.map(({ percent }) => percent)).toEqual([66.6, 33.3]);
  });

  it('#1284 TC6 names a state without a label by its key, and has no share for one without lines', () => {
    const summary = { rows: [heldIn('scrapped', 'PCE', 4), heldIn('available', 'PCE', 0)] };

    expect(stateSharesOf(summary, labels)).toEqual([
      {
        stateKey: 'scrapped',
        label: 'scrapped',
        tone: undefined,
        percent: 100,
        shownPercent: '100',
      },
    ]);
  });
});
