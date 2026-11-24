import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  addMoney,
  allocateMoney,
  compareMoney,
  convertMoney,
  exchangeRate,
  money,
  multiplyMoney,
  negateMoney,
  splitMoney,
  subtractMoney,
  toStorageAmount,
} from '../src';

describe('money input', () => {
  it('rejects JavaScript numbers at the type level and at runtime', () => {
    // @ts-expect-error a number is not a decimal string
    expect(() => money(12.5, 'USD')).toThrow(TypeError);
  });
});

describe('money construction', () => {
  it('normalizes to the currency decimals', () => {
    expect(money('5', 'USD')).toEqual({ amount: '5.00', currency: 'USD' });
    expect(money('5', 'JPY')).toEqual({ amount: '5', currency: 'JPY' });
    expect(money('5.5', 'KWD')).toEqual({ amount: '5.500', currency: 'KWD' });
  });

  it('accepts trailing zeros from the database scale', () => {
    expect(money('100.0000', 'JPY').amount).toBe('100');
    expect(money('10.5000', 'USD').amount).toBe('10.50');
  });

  it('rejects more decimals than the currency allows', () => {
    expect(() => money('1.5', 'JPY')).toThrow(/allows 0 decimal places/);
    expect(() => money('1.005', 'USD')).toThrow(/allows 2 decimal places/);
    expect(() => money('1.0005', 'KWD')).toThrow(/allows 3 decimal places/);
  });

  it('fails closed on unknown and malformed currencies', () => {
    expect(() => money('1.00', 'XXX')).toThrow(/Unknown currency/);
    expect(() => money('1.00', 'usd')).toThrow(TypeError);
    expect(() => money('1.00', 'USDX')).toThrow(TypeError);
  });

  it('rejects amounts that overflow NUMERIC(20,4)', () => {
    expect(() => money('1' + '0'.repeat(18), 'USD')).toThrow(/NUMERIC/);
    expect(money('9'.repeat(16), 'USD').amount).toBe(`${'9'.repeat(16)}.00`);
  });

  it('stores at four decimals', () => {
    expect(toStorageAmount(money('12.5', 'USD'))).toBe('12.5000');
    expect(toStorageAmount(money('12', 'JPY'))).toBe('12.0000');
  });

  it('never yields negative zero', () => {
    expect(negateMoney(money('0', 'USD')).amount).toBe('0.00');
    expect(multiplyMoney(money('0.01', 'USD'), '-0.1', 'half-up').amount).toBe('0.00');
  });
});

describe('money arithmetic', () => {
  it('adds 0.10 and 0.20 as 0.30', () => {
    const sum = addMoney(money('0.10', 'USD'), money('0.20', 'USD'));
    expect(sum).toEqual({ amount: '0.30', currency: 'USD' });
    expect(sum.amount).not.toBe(String(0.1 + 0.2));
  });

  it('subtracts and compares within one currency', () => {
    const left = money('10.00', 'BDT');
    const right = money('3.50', 'BDT');
    expect(subtractMoney(left, right)).toEqual({ amount: '6.50', currency: 'BDT' });
    expect(subtractMoney(right, left).amount).toBe('-6.50');
    expect(compareMoney(left, right)).toBe(1);
    expect(compareMoney(right, left)).toBe(-1);
    expect(compareMoney(left, left)).toBe(0);
  });

  it('refuses to combine different currencies', () => {
    expect(() => addMoney(money('1.00', 'USD'), money('1.00', 'INR'))).toThrow(/Convert/);
    expect(() => compareMoney(money('1.00', 'USD'), money('1.00', 'EUR'))).toThrow(/Convert/);
  });

  it('multiplies by a rate with an explicit mode and the currency scale', () => {
    expect(multiplyMoney(money('10.00', 'SGD'), '0.3333', 'half-up')).toEqual({
      amount: '3.33',
      currency: 'SGD',
    });
    expect(multiplyMoney(money('100', 'JPY'), '0.055', 'half-up').amount).toBe('6');
    expect(multiplyMoney(money('100', 'JPY'), '0.055', 'half-even').amount).toBe('6');
    expect(multiplyMoney(money('10', 'JPY'), '0.25', 'half-up').amount).toBe('3');
    expect(multiplyMoney(money('10', 'JPY'), '0.25', 'half-even').amount).toBe('2');
    expect(multiplyMoney(money('1.000', 'KWD'), '0.0005', 'half-up').amount).toBe('0.001');
    expect(multiplyMoney(money('1.000', 'KWD'), '0.0005', 'half-even').amount).toBe('0.000');
  });
});

describe('exchange rates and conversion', () => {
  it('pads a rate to 10 decimals and rejects bad ones', () => {
    expect(exchangeRate('83.2')).toBe('83.2000000000');
    expect(() => exchangeRate('0')).toThrow(/positive/);
    expect(() => exchangeRate('-1')).toThrow(/positive/);
    expect(() => exchangeRate('1.12345678901')).toThrow(/10 are allowed/);
    expect(() => exchangeRate(83.2 as unknown as string)).toThrow(TypeError);
  });

  it('converts and rounds once at the end', () => {
    expect(convertMoney(money('2.00', 'USD'), '83.2', 'INR', 'half-up')).toEqual({
      amount: '166.40',
      currency: 'INR',
    });
  });

  it('rounds to the target currency decimals', () => {
    expect(convertMoney(money('10.00', 'USD'), '149.55', 'JPY', 'half-up').amount).toBe('1496');
    expect(convertMoney(money('10.00', 'USD'), '0.3075', 'KWD', 'half-up').amount).toBe('3.075');
    expect(convertMoney(money('1.00', 'USD'), '0.30755', 'KWD', 'half-even').amount).toBe('0.308');
  });

  it('does not round the rate before multiplying', () => {
    const converted = convertMoney(money('1000000.00', 'USD'), '0.0000000001', 'EUR', 'half-up');
    expect(converted.amount).toBe('0.00');
    const big = convertMoney(money('99999999999.99', 'USD'), '1.0000000001', 'EUR', 'half-up');
    expect(big.amount).toBe('100000000009.99');
  });

  it('rejects an unknown target currency', () => {
    expect(() => convertMoney(money('1.00', 'USD'), '2', 'ZZZ', 'half-up')).toThrow(/Unknown/);
  });
});

describe('allocation', () => {
  const sum = (parts: { amount: string }[]) =>
    parts.reduce((acc, part) => acc.plus(part.amount), new Decimal(0)).toFixed();

  it('splits without losing a cent', () => {
    const parts = splitMoney(money('100.00', 'USD'), 3);
    expect(parts.map((p) => p.amount)).toEqual(['33.34', '33.33', '33.33']);
    expect(sum(parts)).toBe('100');
  });

  it('allocates by ratio and gives remainders to the largest fractions', () => {
    const parts = allocateMoney(money('0.05', 'USD'), ['3', '7']);
    expect(parts.map((p) => p.amount)).toEqual(['0.02', '0.03']);
    const uneven = allocateMoney(money('10.00', 'USD'), ['1', '1', '1']);
    expect(uneven.map((p) => p.amount)).toEqual(['3.34', '3.33', '3.33']);
  });

  it('works in 0-decimal currencies', () => {
    const parts = splitMoney(money('100', 'JPY'), 3);
    expect(parts.map((p) => p.amount)).toEqual(['34', '33', '33']);
  });

  it('works in 3-decimal currencies', () => {
    const parts = allocateMoney(money('1.000', 'KWD'), ['1', '1', '1']);
    expect(parts.map((p) => p.amount)).toEqual(['0.334', '0.333', '0.333']);
    expect(sum(parts)).toBe('1');
  });

  it('allocates negative amounts symmetrically', () => {
    const parts = splitMoney(money('-100.00', 'USD'), 3);
    expect(parts.map((p) => p.amount)).toEqual(['-33.34', '-33.33', '-33.33']);
  });

  it('gives nothing to a zero ratio', () => {
    const parts = allocateMoney(money('10.00', 'USD'), ['1', '0', '1']);
    expect(parts.map((p) => p.amount)).toEqual(['5.00', '0.00', '5.00']);
  });

  it('handles more parts than minor units', () => {
    const parts = splitMoney(money('0.02', 'USD'), 5);
    expect(parts.map((p) => p.amount)).toEqual(['0.01', '0.01', '0.00', '0.00', '0.00']);
  });

  it('rejects empty, negative and all-zero ratios and bad part counts', () => {
    expect(() => allocateMoney(money('1.00', 'USD'), [])).toThrow(/at least one/);
    expect(() => allocateMoney(money('1.00', 'USD'), ['-1', '2'])).toThrow(/negative/);
    expect(() => allocateMoney(money('1.00', 'USD'), ['0', '0'])).toThrow(/positive sum/);
    expect(() => splitMoney(money('1.00', 'USD'), 0)).toThrow(/positive integer/);
    expect(() => splitMoney(money('1.00', 'USD'), 1.5)).toThrow(/positive integer/);
  });
});
