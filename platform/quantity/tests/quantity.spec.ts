import { describe, expect, it } from 'vitest';
import {
  BASE_UNITS,
  UNITS,
  addCatchWeight,
  addQuantity,
  catchWeight,
  compareQuantity,
  convertByFactor,
  convertQuantity,
  isKnownUnit,
  isZeroQuantity,
  measurement,
  quantity,
  subtractCatchWeight,
  subtractQuantity,
  toStorageQuantity,
  unitDecimals,
  unitInfo,
} from '../src';

const kg = (value: string) => quantity(value, 'KGM');
const pieces = (value: string) => quantity(value, 'NAR');

describe('unit table', () => {
  it('knows the standard units with a dimension and an exact factor', () => {
    expect(unitInfo('GRM')).toEqual({ code: 'GRM', name: 'gram', dimension: 'mass', factor: '0.001', decimals: 6 });
    expect(unitInfo('NAR').dimension).toBe('count');
    expect(unitDecimals('NAR')).toBe(0);
    expect(isKnownUnit('KGM')).toBe(true);
    expect(isKnownUnit('ZZZ')).toBe(false);
    expect(isKnownUnit(1 as unknown as string)).toBe(false);
  });

  it('gives every dimension with fixed factors a base unit of factor 1', () => {
    for (const [dimension, code] of Object.entries(BASE_UNITS)) {
      expect(UNITS[code]).toMatchObject({ dimension, factor: '1' });
    }
  });

  it('fails closed on unknown and malformed codes', () => {
    expect(() => unitInfo('ZZZ')).toThrow(/Unknown unit ZZZ/);
    expect(() => unitInfo('kg')).toThrow(TypeError);
    expect(() => unitInfo('KILO')).toThrow(TypeError);
    expect(() => quantity('1', 'ZZZ')).toThrow(/Unknown unit/);
  });
});

describe('quantity', () => {
  it('carries its unit and pads to the unit decimals', () => {
    expect(kg('12.5')).toEqual({ value: '12.500000', unit: 'KGM' });
    expect(pieces('120')).toEqual({ value: '120', unit: 'NAR' });
    expect(pieces('120.000000').value).toBe('120');
  });

  it('rejects more decimals than the unit allows, numbers and overflow', () => {
    expect(() => pieces('120.5')).toThrow(/NAR allows 0 decimal places/);
    expect(() => kg('0.0000001')).toThrow(/KGM allows 6 decimal places/);
    expect(() => kg(5 as unknown as string)).toThrow(TypeError);
    expect(() => kg('1' + '0'.repeat(14))).toThrow(/NUMERIC\(20,6\)/);
    expect(kg('9'.repeat(14)).value).toBe(`${'9'.repeat(14)}.000000`);
  });

  it('stores at six decimals', () => {
    expect(toStorageQuantity(pieces('120'))).toBe('120.000000');
    expect(toStorageQuantity(kg('2.5'))).toBe('2.500000');
  });

  it('adds, subtracts and compares within one unit', () => {
    expect(addQuantity(kg('0.1'), kg('0.2'))).toEqual(kg('0.3'));
    expect(subtractQuantity(kg('1'), kg('0.000001')).value).toBe('0.999999');
    expect(compareQuantity(kg('2'), kg('10'))).toBe(-1);
    expect(compareQuantity(kg('2'), kg('2.000'))).toBe(0);
    expect(compareQuantity(kg('3'), kg('2'))).toBe(1);
    expect(isZeroQuantity(kg('0'))).toBe(true);
  });

  it('refuses to combine different units', () => {
    expect(() => addQuantity(kg('10'), pieces('2'))).toThrow(/Cannot combine KGM with NAR/);
    expect(() => subtractQuantity(kg('10'), quantity('10', 'GRM'))).toThrow(/Convert/);
    expect(() => compareQuantity(kg('1'), quantity('1', 'TNE'))).toThrow(/Convert/);
  });
});

describe('conversion within a dimension', () => {
  it('uses the exact factors and rounds once to the target unit', () => {
    expect(convertQuantity(quantity('1500', 'GRM'), 'KGM', 'half-up')).toEqual(kg('1.5'));
    expect(convertQuantity(quantity('2.5', 'TNE'), 'KGM', 'half-up').value).toBe('2500.000000');
    expect(convertQuantity(quantity('1', 'LBR'), 'KGM', 'half-up').value).toBe('0.453592');
    expect(convertQuantity(quantity('3', 'DZN'), 'H87', 'half-up')).toEqual(quantity('36', 'H87'));
    expect(convertQuantity(quantity('2', 'HUR'), 'MIN', 'half-up').value).toBe('120.000000');
    // Square foot, for the warehouse size of space ("Size Of Space" in sqft).
    expect(convertQuantity(quantity('1000', 'FTK'), 'MTK', 'half-up').value).toBe('92.903040');
  });

  it('applies the rounding mode on ties', () => {
    expect(convertQuantity(quantity('5', 'MGM'), 'GRM', 'half-up').value).toBe('0.005000');
    expect(convertQuantity(quantity('25', 'H87'), 'DZN', 'half-even').value).toBe('2.083333');
    expect(convertQuantity(quantity('6', 'H87'), 'PR', 'half-up').value).toBe('3');
    expect(convertQuantity(quantity('5', 'H87'), 'PR', 'half-even').value).toBe('2');
    expect(convertQuantity(quantity('5', 'H87'), 'PR', 'half-up').value).toBe('3');
  });

  it('refuses to cross dimensions or use a unit with no fixed factor', () => {
    expect(() => convertQuantity(pieces('10'), 'KGM', 'half-up')).toThrow(/no fixed conversion.*convertByFactor/);
    expect(() => convertQuantity(quantity('2', 'XBG'), 'KGM', 'half-up')).toThrow(/no fixed conversion/);
    expect(() => convertQuantity(quantity('2', 'XBG'), 'XSA', 'half-up')).toThrow(/no fixed conversion/);
  });
});

describe('conversion with an item factor', () => {
  it('converts bags and trays with the factor from the item master', () => {
    expect(convertByFactor(quantity('3', 'XBG'), 'KGM', '50', 'half-up')).toEqual(kg('150'));
    expect(convertByFactor(quantity('4', 'XPU'), 'H87', '30', 'half-up')).toEqual(quantity('120', 'H87'));
    expect(convertByFactor(pieces('3'), 'KGM', '2.35', 'half-up')).toEqual(kg('7.05'));
  });

  it('rounds once to the target unit decimals', () => {
    expect(convertByFactor(kg('10'), 'XBG', '0.0333333', 'half-up').value).toBe('0.333333');
    expect(convertByFactor(kg('1'), 'NAR', '2.5', 'half-even').value).toBe('2');
    expect(convertByFactor(kg('1'), 'NAR', '3.5', 'half-even').value).toBe('4');
  });

  it('rejects a non-positive factor and a factor for a fixed relation', () => {
    expect(() => convertByFactor(quantity('1', 'XBG'), 'KGM', '0', 'half-up')).toThrow(/positive/);
    expect(() => convertByFactor(quantity('1', 'XBG'), 'KGM', '-50', 'half-up')).toThrow(/positive/);
    expect(() => convertByFactor(quantity('1500', 'GRM'), 'KGM', '0.01', 'half-up')).toThrow(/fixed relation/);
  });
});

describe('catch weight', () => {
  it('holds a count and a weight side by side', () => {
    expect(catchWeight(pieces('120'), kg('287.45'))).toEqual({
      count: { value: '120', unit: 'NAR' },
      weight: { value: '287.450000', unit: 'KGM' },
    });
  });

  it('needs a count unit and a mass unit', () => {
    expect(() => catchWeight(kg('120'), kg('287.45'))).toThrow(/count unit/);
    expect(() => catchWeight(pieces('120'), pieces('287'))).toThrow(/mass unit/);
    expect(() => catchWeight(pieces('120'), quantity('2', 'XBG'))).toThrow(/mass unit/);
  });

  it('adds and subtracts pairs component-wise, unit by unit', () => {
    const total = addCatchWeight(catchWeight(pieces('10'), kg('25.5')), catchWeight(pieces('5'), kg('12.25')));
    expect(total).toEqual({ count: pieces('15'), weight: kg('37.75') });
    expect(subtractCatchWeight(total, catchWeight(pieces('15'), kg('37.75')))).toEqual({
      count: pieces('0'),
      weight: kg('0'),
    });
    expect(() =>
      addCatchWeight(catchWeight(pieces('1'), kg('2')), catchWeight(pieces('1'), quantity('2000', 'GRM'))),
    ).toThrow(/Cannot combine KGM with GRM/);
  });

  it('rejects opposite signs and malformed values', () => {
    expect(() => catchWeight(pieces('-1'), kg('2'))).toThrow(/opposite signs/);
    expect(() => catchWeight(pieces('1'), kg('-2'))).toThrow(/opposite signs/);
    expect(catchWeight(pieces('-1'), kg('-2')).weight.value).toBe('-2.000000');
    expect(catchWeight(pieces('0'), kg('-2')).count.value).toBe('0');
    expect(() => catchWeight({ value: '1.5', unit: 'NAR' }, kg('2'))).toThrow(/NAR allows 0/);
  });
});

describe('measurement', () => {
  it('validates a reading with its unit at three decimals', () => {
    expect(measurement('12.5', 'P1')).toEqual({ value: '12.500', unit: 'P1' });
    expect(measurement('37.25', 'CEL').value).toBe('37.250');
    expect(() => measurement('7.2501', 'P1')).toThrow(/at most 3/);
    expect(() => measurement('1000000000', 'P1')).toThrow(/NUMERIC\(12,3\)/);
    expect(() => measurement('1', 'ZZZ')).toThrow(/Unknown unit/);
  });
});
