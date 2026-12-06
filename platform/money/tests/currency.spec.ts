import { describe, expect, it, vi } from 'vitest';
import {
  CURRENCIES,
  currencyDecimals,
  currencyInfo,
  formatMoney,
  isKnownCurrency,
  money,
} from '../src';

describe('currency table', () => {
  it('covers the required currencies with the right decimals', () => {
    const expected: Record<string, number> = {
      INR: 2,
      BDT: 2,
      LKR: 2,
      AED: 2,
      SAR: 2,
      KWD: 3,
      BHD: 3,
      OMR: 3,
      JPY: 0,
      KRW: 0,
      VND: 0,
      IDR: 2,
      MYR: 2,
      SGD: 2,
      THB: 2,
      USD: 2,
      EUR: 2,
      GBP: 2,
    };
    for (const [code, decimals] of Object.entries(expected)) {
      expect(currencyDecimals(code)).toBe(decimals);
    }
  });

  it('only uses 0, 2 or 3 decimals and upper-case codes', () => {
    for (const info of Object.values(CURRENCIES)) {
      expect([0, 2, 3]).toContain(info.decimals);
      expect(info.code).toMatch(/^[A-Z]{3}$/);
    }
  });

  it('fails closed for unknown codes', () => {
    expect(isKnownCurrency('XXX')).toBe(false);
    expect(isKnownCurrency('USD')).toBe(true);
    expect(() => currencyInfo('XXX')).toThrow(/Unknown currency/);
    expect(() => currencyInfo('toString')).toThrow(TypeError);
    expect(() => currencyDecimals('')).toThrow(TypeError);
    expect(() => currencyDecimals(undefined as unknown as string)).toThrow(TypeError);
  });
});

describe('formatMoney', () => {
  it('groups with the locale the caller supplies', () => {
    expect(formatMoney(money('1234567.5', 'INR'), 'en-IN')).toBe('₹12,34,567.50');
    expect(formatMoney(money('1234567.5', 'INR'), 'en-US')).toBe('₹1,234,567.50');
    expect(formatMoney(money('1234.5', 'USD'), 'en-US')).toBe('$1,234.50');
    expect(formatMoney(money('-1234.5', 'USD'), 'en-US')).toBe('-$1,234.50');
  });

  it('uses the currency decimals', () => {
    expect(formatMoney(money('1234', 'JPY'), 'en-US')).toBe('¥1,234');
    expect(formatMoney(money('1.5', 'KWD'), 'en-US', { display: 'code' })).toMatch(/KWD\s1\.500/);
  });

  it('keeps large amounts exact', () => {
    expect(formatMoney(money('9007199254740993.01', 'USD'), 'en-US')).toBe('$9,007,199,254,740,993.01');
  });

});

describe('formatMoney formatter cache', () => {
  it('#158 TC1 builds one formatter for the same locale, currency and display', () => {
    const construct = vi.spyOn(Intl, 'NumberFormat');
    formatMoney(money('1.50', 'USD'), 'sv-SE');
    formatMoney(money('2.50', 'USD'), 'sv-SE');
    expect(construct).toHaveBeenCalledTimes(1);
    construct.mockRestore();
  });

  it('#158 TC2 builds a formatter per locale, currency and display', () => {
    const construct = vi.spyOn(Intl, 'NumberFormat');
    formatMoney(money('1.50', 'USD'), 'fi-FI');
    formatMoney(money('1.50', 'USD'), 'nb-NO');
    formatMoney(money('1.50', 'EUR'), 'fi-FI');
    formatMoney(money('1.50', 'USD'), 'fi-FI', { display: 'code' });
    expect(construct).toHaveBeenCalledTimes(4);
    construct.mockRestore();
  });
});
