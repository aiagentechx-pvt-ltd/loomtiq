import Decimal from 'decimal.js';
import { describe, expect, it, vi } from 'vitest';
import {
  addDecimal,
  compareDecimal,
  fixedDecimal,
  formatDecimal,
  parseDecimal,
  plainString,
  roundDecimal,
  roundExact,
  subtractDecimal,
  toFixedString,
} from '../src';

describe('parseDecimal', () => {
  it('keeps the global Decimal precision at its default', () => {
    parseDecimal('1.5');
    expect(Decimal.precision).toBe(20);
  });

  it('rejects JavaScript numbers and other non-strings at runtime', () => {
    expect(() => parseDecimal(0.1 as unknown as string)).toThrow(/JavaScript numbers/);
    expect(() => parseDecimal(10n as unknown as string)).toThrow(TypeError);
    expect(() => parseDecimal(null as unknown as string)).toThrow(TypeError);
  });

  it('rejects numbers at the type level', () => {
    // @ts-expect-error a number is not a decimal string
    expect(() => parseDecimal(1)).toThrow(TypeError);
  });

  it('rejects scientific notation, blanks, padded zeros and signs', () => {
    for (const bad of ['1e2', '', '01.2', '+1', '.5', '1.', ' 1', '1,000']) {
      expect(() => parseDecimal(bad)).toThrow(TypeError);
    }
  });

  it('keeps more than 20 significant digits exact', () => {
    const product = parseDecimal('12345678901234567890.1234').times(parseDecimal('2'));
    expect(plainString(product)).toBe('24691357802469135780.2468');
  });
});

describe('rounding', () => {
  it('rounds half-up and half-even on ties', () => {
    expect(roundDecimal('1.005', 2, 'half-up')).toBe('1.01');
    expect(roundDecimal('1.005', 2, 'half-even')).toBe('1.00');
    expect(roundDecimal('1.015', 2, 'half-even')).toBe('1.02');
    expect(roundDecimal('2.5', 0, 'half-even')).toBe('2');
    expect(roundDecimal('3.5', 0, 'half-even')).toBe('4');
    expect(roundDecimal('-2.5', 0, 'half-up')).toBe('-3');
  });

  it('rejects an unknown rounding mode and a bad scale', () => {
    expect(() => roundDecimal('1.5', 0, 'up' as unknown as 'half-up')).toThrow(/rounding mode/);
    expect(() => roundDecimal('1.5', -1, 'half-up')).toThrow(/Scale/);
    expect(() => roundExact(parseDecimal('1.5'), 1.5, 'half-up')).toThrow(/Scale/);
  });

  it('never yields negative zero', () => {
    expect(toFixedString(parseDecimal('-0.001'), 2)).toBe('0.00');
    expect(roundDecimal('-0.004', 2, 'half-up')).toBe('0.00');
  });
});

describe('fixedDecimal', () => {
  it('pads to the scale and rejects extra decimals instead of rounding', () => {
    expect(fixedDecimal('12.5', 20, 4, 'Amount')).toBe('12.5000');
    expect(() => fixedDecimal('1.23456', 20, 4, 'Amount')).toThrow(/Amount has 5 decimal places/);
  });

  it('rejects values that overflow the precision', () => {
    expect(fixedDecimal('9'.repeat(8), 10, 2, 'Value')).toBe(`${'9'.repeat(8)}.00`);
    expect(() => fixedDecimal('1' + '0'.repeat(8), 10, 2, 'Value')).toThrow(/NUMERIC\(10,2\)/);
  });
});

describe('arithmetic and comparison', () => {
  it('adds 0.1 and 0.2 as 0.3', () => {
    expect(addDecimal('0.1', '0.2')).toBe('0.3');
    expect(subtractDecimal('1', '0.000001')).toBe('0.999999');
  });

  it('compares three ways', () => {
    expect(compareDecimal('1.10', '1.1')).toBe(0);
    expect(compareDecimal('2', '10')).toBe(-1);
    expect(compareDecimal('-1', '-2')).toBe(1);
  });
});

describe('formatDecimal', () => {
  it('groups by locale without passing through a JavaScript number', () => {
    expect(formatDecimal('1234567.125', 'en-IN', 3)).toBe('12,34,567.125');
    expect(formatDecimal('9007199254740993.5', 'en-US', 1)).toBe('9,007,199,254,740,993.5');
  });
});

describe('formatDecimal formatter cache', () => {
  it('#158 TC1 builds one formatter for the same locale and decimals', () => {
    const construct = vi.spyOn(Intl, 'NumberFormat');
    formatDecimal('1.5', 'sv-SE', 2);
    formatDecimal('2.5', 'sv-SE', 2);
    expect(construct).toHaveBeenCalledTimes(1);
    construct.mockRestore();
  });

  it('#158 TC2 builds a formatter per locale and per decimals', () => {
    const construct = vi.spyOn(Intl, 'NumberFormat');
    formatDecimal('1.5', 'fi-FI', 2);
    formatDecimal('1.5', 'fi-FI', 3);
    formatDecimal('1.5', 'nb-NO', 2);
    expect(construct).toHaveBeenCalledTimes(3);
    construct.mockRestore();
  });
});
