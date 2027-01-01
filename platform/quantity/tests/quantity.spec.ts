import { fixedDecimal } from '@loomtiq/decimal';
import { describe, expect, it } from 'vitest';
import {
  QUANTITY_INTEGER_DIGITS,
  QUANTITY_PRECISION,
  QUANTITY_SCALE,
  BASE_UNITS,
  UNITS,
  addCatchWeight,
  addQuantity,
  catchWeight,
  compareQuantity,
  convertByDirectedFactor,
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

describe('#105 yards, feet, packs and other added units', () => {
  it('#105 TC1 knows the twelve added units with name, dimension, factor and decimals', () => {
    const rows = [
      ['YRD', 'yard', 'length', '0.9144', 6],
      ['FOT', 'foot', 'length', '0.3048', 6],
      ['INH', 'inch', 'length', '0.0254', 6],
      ['ONZ', 'ounce', 'mass', '0.028349523125', 6],
      ['GM', 'gram per square metre', 'mass_per_area', '1', 6],
      ['FTQ', 'cubic foot', 'volume', '28.316846592', 6],
      ['GLL', 'gallon (US)', 'volume', '3.785411784', 6],
      ['ST', 'sheet', 'count', '1', 0],
      ['SET', 'set', 'count', null, 0],
      ['RM', 'ream', 'count', null, 0],
      ['KWH', 'kilowatt hour', 'energy', '1', 6],
      ['MON', 'month', 'time', null, 6],
    ] as const;
    for (const [code, name, dimension, factor, decimals] of rows) {
      expect(unitInfo(code)).toEqual({ code, name, dimension, factor, decimals });
    }
  });

  it('#105 TC2 converts length exactly and rounds once', () => {
    expect(convertQuantity(quantity('1000', 'YRD'), 'MTR', 'half-up').value).toBe('914.400000');
    expect(convertQuantity(quantity('12', 'INH'), 'FOT', 'half-up').value).toBe('1.000000');
    expect(convertQuantity(quantity('3', 'FOT'), 'YRD', 'half-up').value).toBe('1.000000');
    expect(convertQuantity(quantity('36', 'INH'), 'YRD', 'half-up').value).toBe('1.000000');
  });

  it('#105 TC3 converts ounces to pounds and kilograms', () => {
    expect(convertQuantity(quantity('16', 'ONZ'), 'LBR', 'half-up').value).toBe('1.000000');
    expect(convertQuantity(quantity('1000', 'ONZ'), 'KGM', 'half-up').value).toBe('28.349523');
  });

  it('#105 TC4 converts gallons and cubic feet to litres and cubic metres', () => {
    expect(convertQuantity(quantity('1000', 'GLL'), 'LTR', 'half-up').value).toBe('3785.411784');
    expect(convertQuantity(quantity('1000', 'FTQ'), 'MTQ', 'half-up').value).toBe('28.316847');
  });

  it('#105 TC5 refuses units with no fixed factor and units of another dimension', () => {
    expect(() => convertQuantity(quantity('1', 'SET'), 'H87', 'half-up')).toThrow(/no fixed conversion/);
    expect(() => convertQuantity(quantity('1', 'RM'), 'ST', 'half-up')).toThrow(/no fixed conversion/);
    expect(() => convertQuantity(quantity('1', 'MON'), 'DAY', 'half-up')).toThrow(/no fixed conversion/);
    expect(() => convertQuantity(quantity('1', 'GM'), 'KGM', 'half-up')).toThrow(/no fixed conversion/);
    expect(() => convertQuantity(quantity('1', 'KWH'), 'HUR', 'half-up')).toThrow(/no fixed conversion/);
  });

  it('#105 TC6 converts sets and reams with the item factor', () => {
    expect(convertByFactor(quantity('3', 'SET'), 'H87', '4', 'half-up')).toEqual(quantity('12', 'H87'));
    expect(convertByFactor(quantity('2', 'RM'), 'ST', '500', 'half-up')).toEqual(quantity('1000', 'ST'));
  });

  it('#105 TC7 holds decimals by unit', () => {
    expect(() => quantity('2.5', 'SET')).toThrow(/0 decimal/);
    expect(quantity('180.5', 'GM').value).toBe('180.500000');
  });

  it('#105 TC8 has a base unit of factor 1 for fabric weight and energy', () => {
    expect(BASE_UNITS).toMatchObject({ mass_per_area: 'GM', energy: 'KWH' });
  });
});

describe('#143 units for density, viscosity, dimensionless readings and micrometres', () => {
  it('#143 TC1 converts kilograms per litre to grams per litre', () => {
    expect(convertQuantity(quantity('1.32', 'B35'), 'GL', 'half-up')).toEqual(quantity('1320', 'GL'));
  });

  it('#143 TC2 converts centipoise to millipascal seconds one to one', () => {
    expect(convertQuantity(quantity('85', 'C7'), 'C24', 'half-up')).toEqual(quantity('85', 'C24'));
  });

  it('#143 TC3 converts micrometres to millimetres', () => {
    expect(convertQuantity(quantity('25', '4H'), 'MMT', 'half-up')).toEqual(quantity('0.025', 'MMT'));
  });

  it('#143 TC4 refuses to convert a dimensionless reading to a percent', () => {
    expect(() => convertQuantity(quantity('1', 'C62'), 'P1', 'half-up')).toThrow(
      /C62 .*no fixed conversion to P1/,
    );
  });

  it('#143 TC5 knows the six added units and still refuses an unknown code', () => {
    const rows = [
      ['B35', 'kilogram per litre', 'mass_per_volume', '1', 6],
      ['GL', 'gram per litre', 'mass_per_volume', '0.001', 6],
      ['C24', 'millipascal second', 'dynamic_viscosity', '1', 6],
      ['C7', 'centipoise', 'dynamic_viscosity', '1', 6],
      ['C62', 'one', 'dimensionless', '1', 6],
      ['4H', 'micrometre', 'length', '0.000001', 6],
    ] as const;
    for (const [code, name, dimension, factor, decimals] of rows) {
      expect(unitInfo(code)).toEqual({ code, name, dimension, factor, decimals });
    }
    expect(() => unitInfo('C99')).toThrow(/Unknown unit C99/);
  });

  it('#143 TC5 has a base unit of factor 1 for density, viscosity and dimensionless readings', () => {
    expect(BASE_UNITS).toMatchObject({
      mass_per_volume: 'B35',
      dynamic_viscosity: 'C24',
      dimensionless: 'C62',
    });
    for (const code of ['B35', 'C24', 'C62']) expect(unitInfo(code).factor).toBe('1');
  });
});

describe('#755 integer digits of the quantity column', () => {
  it('#755 TC4 names the limit as precision minus scale and the column holds exactly that many', () => {
    expect(QUANTITY_INTEGER_DIGITS).toBe(14);
    const widest = `${'9'.repeat(QUANTITY_INTEGER_DIGITS)}.999999`;
    expect(fixedDecimal(widest, QUANTITY_PRECISION, QUANTITY_SCALE, 'Quantity')).toBe(widest);
    const tooWide = `1${'0'.repeat(QUANTITY_INTEGER_DIGITS)}`;
    expect(() => fixedDecimal(tooWide, QUANTITY_PRECISION, QUANTITY_SCALE, 'Quantity')).toThrow();
  });
});

describe('#1564 conversion by a factor in a direction', () => {
  const densityConversion = {
    toUnit: 'KGM',
    factor: '1.32',
    direction: 'multiply',
    decimals: 3,
    mode: 'half-up',
  } as const;

  it('#1564 TC1 multiplies 10 litres by 1.32 to 13.2 kilograms', () => {
    expect(convertByDirectedFactor(quantity('10', 'LTR'), densityConversion)).toEqual(kg('13.200'));
  });

  it('#1564 TC2 divides by the stored factor and gives back the posted quantity', () => {
    const back = convertByDirectedFactor(kg('13.2'), {
      ...densityConversion,
      toUnit: 'LTR',
      direction: 'divide',
    });
    expect(back).toEqual(quantity('10', 'LTR'));
  });

  it('#1564 TC3 rounds once to the caller decimals with the caller mode', () => {
    const third = convertByDirectedFactor(kg('1'), {
      ...densityConversion,
      toUnit: 'LTR',
      factor: '3',
      direction: 'divide',
    });
    expect(third).toEqual(quantity('0.333', 'LTR'));
    const half = { ...densityConversion, toUnit: 'LTR', factor: '0.5', decimals: 0 };
    expect(convertByDirectedFactor(kg('5'), half).value).toBe('3.000000');
    expect(convertByDirectedFactor(kg('5'), { ...half, mode: 'half-even' }).value).toBe('2.000000');
  });

  it('#1564 TC4 refuses units with a fixed relation as convertByFactor does', () => {
    const toGrams = { ...densityConversion, toUnit: 'GRM' };
    expect(() => convertByDirectedFactor(kg('1'), toGrams)).toThrow(/fixed relation/);
    expect(() => convertByDirectedFactor(kg('1'), { ...toGrams, direction: 'divide' })).toThrow(
      /fixed relation/,
    );
  });

  it('#1564 TC5 refuses a factor that is not positive and decimals above the target unit', () => {
    const litres = quantity('10', 'LTR');
    expect(() => convertByDirectedFactor(litres, { ...densityConversion, factor: '0' })).toThrow(
      /positive/,
    );
    expect(() =>
      convertByDirectedFactor(litres, { ...densityConversion, factor: '-1.32' }),
    ).toThrow(/positive/);
    expect(() =>
      convertByDirectedFactor(litres, { ...densityConversion, factor: '0', direction: 'divide' }),
    ).toThrow(/positive/);
    expect(() => convertByDirectedFactor(litres, { ...densityConversion, decimals: 7 })).toThrow(
      /KGM allows 6 decimal places/,
    );
    expect(() =>
      convertByDirectedFactor(litres, { ...densityConversion, toUnit: 'NAR', decimals: 1 }),
    ).toThrow(/NAR allows 0 decimal places/);
  });

  it('#1564 TC6 returns zero when the result rounds to zero', () => {
    const tiny = convertByDirectedFactor(quantity('0.0001', 'LTR'), densityConversion);
    expect(tiny).toEqual(kg('0'));
  });
});
