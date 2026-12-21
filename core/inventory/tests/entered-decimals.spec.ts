import { quantity } from '@loomtiq/quantity';
import { hasTooManyDecimals, takesWholeRest, toBaseQuantity, type ItemUnits } from '../domain';

const pieceItem: ItemUnits = { baseUnit: 'H87', conversions: [], roundMode: 'half-up' };

describe('entered quantity decimals', () => {
  it('#968 TC1 flags 10.5 of a unit with 0 decimals and names no other value', () => {
    expect(hasTooManyDecimals({ value: '10.5', unit: 'H87' })).toBe(true);
    expect(hasTooManyDecimals({ value: '-10.5', unit: 'NAR' })).toBe(true);
    expect(hasTooManyDecimals({ value: '0.000001', unit: 'H87' })).toBe(true);
  });

  it('#968 TC2 passes a quantity within its unit decimals, also as the database reads it back', () => {
    expect(hasTooManyDecimals({ value: '10', unit: 'H87' })).toBe(false);
    expect(hasTooManyDecimals({ value: '800.000000', unit: 'H87' })).toBe(false);
    expect(hasTooManyDecimals({ value: '1.25', unit: 'KGM' })).toBe(false);
    expect(hasTooManyDecimals({ value: '0.123456', unit: 'KGM' })).toBe(false);
    expect(hasTooManyDecimals({ value: '0.1234567', unit: 'KGM' })).toBe(true);
  });

  it('#968 TC1 judges a tenant unit code by the decimals the tenant table gives it', () => {
    const tenantUnits = new Map([
      ['PCS', 0],
      ['MTR', 2],
    ]);

    expect(hasTooManyDecimals({ value: '10.5', unit: 'PCS' }, tenantUnits)).toBe(true);
    expect(hasTooManyDecimals({ value: '10', unit: 'PCS' }, tenantUnits)).toBe(false);
    expect(hasTooManyDecimals({ value: '1.234', unit: 'MTR' }, tenantUnits)).toBe(true);
  });

  it('#968 TC2 falls back to the standard table when the tenant table has no such code', () => {
    const tenantUnits = new Map([['PCS', 0]]);

    expect(hasTooManyDecimals({ value: '10.5', unit: 'H87' }, tenantUnits)).toBe(true);
    expect(hasTooManyDecimals({ value: '1.234', unit: 'KGM' }, tenantUnits)).toBe(false);
  });

  it('#968 TC2 does not judge a unit that is in neither table; the base unit rule decides', () => {
    expect(hasTooManyDecimals({ value: '10.5', unit: 'ZZZ' })).toBe(false);
  });

  it('#968 TC2 leaves the converted base quantity as the round mode made it', () => {
    const quarterDozen = quantity('0.25', 'DZN');

    expect(hasTooManyDecimals(quarterDozen)).toBe(false);
    expect(toBaseQuantity(quarterDozen, pieceItem).baseQuantity).toEqual(quantity('3', 'H87'));
  });

  it('#968 TC3 takes the whole rest of a fractional balance, however it is written', () => {
    const held = { unit: 'H87', onHand: '10.500000', reserved: '0.000000' };

    expect(takesWholeRest({ value: '10.5', unit: 'H87' }, held)).toBe(true);
    expect(takesWholeRest({ value: '-10.5', unit: 'H87' }, held)).toBe(true);
  });

  it('#968 TC3 takes what is left after the reserved part', () => {
    const held = { unit: 'H87', onHand: '10.500000', reserved: '4.250000' };

    expect(takesWholeRest({ value: '6.25', unit: 'H87' }, held)).toBe(true);
    expect(takesWholeRest({ value: '10.5', unit: 'H87' }, held)).toBe(true);
    expect(takesWholeRest({ value: '5', unit: 'H87' }, held)).toBe(false);
  });

  it('#968 TC3 takes the quantity a hold holds', () => {
    const held = { unit: 'H87', onHand: '10.500000', reserved: '10.500000', holdBase: '5.250000' };

    expect(takesWholeRest({ value: '5.25', unit: 'H87' }, held)).toBe(true);
    expect(takesWholeRest({ value: '5.2', unit: 'H87' }, held)).toBe(false);
  });

  it('#968 TC3 compares a line on a hold with its hold alone, not with the free stock', () => {
    const held = { unit: 'H87', onHand: '15.500000', reserved: '10.000000', holdBase: '10.000000' };

    expect(takesWholeRest({ value: '5.5', unit: 'H87' }, held)).toBe(false);
    expect(takesWholeRest({ value: '10', unit: 'H87' }, held)).toBe(true);
  });

  it('#968 TC3 compares a counted quantity with all on hand, not with the free stock', () => {
    const held = { unit: 'H87', onHand: '20.000000', reserved: '9.500000', isCounted: true };

    expect(takesWholeRest({ value: '10.5', unit: 'H87' }, held)).toBe(false);
    expect(takesWholeRest({ value: '20', unit: 'H87' }, held)).toBe(true);
  });

  it('#968 TC3 does not take part of a balance, or the number in another unit', () => {
    const held = { unit: 'H87', onHand: '10.500000', reserved: '0.000000' };

    expect(takesWholeRest({ value: '5.25', unit: 'H87' }, held)).toBe(false);
    expect(takesWholeRest({ value: '10.5', unit: 'SET' }, held)).toBe(false);
  });
});
