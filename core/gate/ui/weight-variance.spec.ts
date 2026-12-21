import { describe, expect, it } from 'vitest';
import { validWeightTolerance, weightVariance } from './weight-variance';

const kg = (value: string) => ({ value, unit: 'KGM' });

describe('weight variance', () => {
  it('#727 TC4 gives +60 and +0.4% for 14,820 against 14,760 kg', () => {
    expect(weightVariance(kg('14820'), kg('14760'))).toEqual({
      kind: 'compared',
      unit: 'KGM',
      difference: '+60',
      percent: '+0.4',
      verdict: null,
    });
  });

  it('#727 TC4 keeps the difference an exact decimal for 14,759.5 against 14,820 kg', () => {
    expect(weightVariance(kg('14759.5'), kg('14820'))).toMatchObject({
      difference: '-60.5',
      percent: '-0.4',
    });
  });

  it('#727 TC4 shows no sign when the weights are equal', () => {
    expect(weightVariance(kg('100'), kg('100'))).toMatchObject({ difference: '0', percent: '0.0' });
  });

  it.each([
    { weighed: '20090', percent: '+0.5' },
    { weighed: '19910', percent: '-0.5' },
  ])(
    '#727 TC4 rounds the tie $percent away from zero, in both directions',
    ({ weighed, percent }) => {
      expect(weightVariance(kg(weighed), kg('20000'))).toMatchObject({ percent });
    },
  );

  it.each([
    { given: { percent: '1' }, valid: true },
    { given: { percent: '0' }, valid: true },
    { given: { percent: '100' }, valid: true },
    { given: { percent: '100.1' }, valid: false },
    { given: { percent: '-1' }, valid: false },
    { given: { percent: '1%' }, valid: false },
    { given: { percent: 1 }, valid: false },
    { given: null, valid: false },
  ])('#727 reads the tolerance $given as valid: $valid', ({ given, valid }) => {
    expect(validWeightTolerance(given) !== undefined).toBe(valid);
  });

  it('#727 TC5 gives no percent and no error for a zero invoice gross weight', () => {
    expect(weightVariance(kg('100'), kg('0'), { percent: '1' })).toMatchObject({
      difference: '+100',
      percent: null,
      verdict: null,
    });
  });

  it('#727 TC6 does not compare weights in different units', () => {
    expect(weightVariance(kg('100'), { value: '100', unit: 'TNE' })).toEqual({
      kind: 'differentUnits',
    });
  });

  it.each([
    { weighed: '14820', verdict: 'within' },
    { weighed: '15000', verdict: 'beyond' },
    { weighed: '14907.6', verdict: 'within' },
    { weighed: '14907.61', verdict: 'beyond' },
    { weighed: '14612.4', verdict: 'within' },
    { weighed: '14612.39', verdict: 'beyond' },
  ])('#727 TC7 judges $weighed against 1% of 14,760 as $verdict', ({ weighed, verdict }) => {
    expect(weightVariance(kg(weighed), kg('14760'), { percent: '1' })).toMatchObject({ verdict });
  });

  it('#727 TC7 gives no verdict when no tolerance is passed', () => {
    expect(weightVariance(kg('14820'), kg('14760'))).toMatchObject({ verdict: null });
  });
});
