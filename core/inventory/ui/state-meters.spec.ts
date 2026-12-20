import { describe, expect, it } from 'vitest';
import type { StateTile } from './state-tiles';
import { stateMetersOf } from './state-meters';

function tile(
  stateKey: string,
  quantities: StateTile['quantities'],
  tone?: StateTile['tone'],
): StateTile {
  return { stateKey, label: stateKey, tone, quantities };
}

describe('state meters', () => {
  it('INV-H2 TC1 gives each of three equal states 33 percent and never more than 100 in all', () => {
    const [meter] = stateMetersOf([
      tile('first', [{ value: '1', unit: 'PCS' }]),
      tile('second', [{ value: '1', unit: 'PCS' }]),
      tile('third', [{ value: '1', unit: 'PCS' }]),
    ]);

    expect(meter?.segments.map(({ percent }) => percent)).toEqual([33, 33, 33]);
  });

  it('INV-H2 TC1 gives a single state the whole bar', () => {
    const [meter] = stateMetersOf([tile('only', [{ value: '4.5', unit: 'MTR' }])]);

    expect(meter?.segments.map(({ percent }) => percent)).toEqual([100]);
  });

  it('INV-H2 TC2 keeps a second unit in its own meter with exact quantities', () => {
    const meters = stateMetersOf([
      tile('available', [
        { value: '3.75', unit: 'MTR' },
        { value: '1200', unit: 'PCS' },
      ]),
      tile('blocked', [{ value: '1.25', unit: 'MTR' }], 'rose'),
    ]);

    expect(meters.map(({ unit }) => unit)).toEqual(['MTR', 'PCS']);
    expect(meters[0]?.segments.map(({ value, percent, tone }) => [value, percent, tone])).toEqual([
      ['3.75 m', 75, 'neutral'],
      ['1.25 m', 25, 'rose'],
    ]);
    expect(meters[1]?.segments.map(({ value, percent }) => [value, percent])).toEqual([
      ['1,200 PCS', 100],
    ]);
  });

  it('draws no meter when no state holds stock', () => {
    expect(stateMetersOf([])).toEqual([]);
  });
});
