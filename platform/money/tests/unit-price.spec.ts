import { quantity } from '@loomtiq/quantity';
import { describe, expect, it } from 'vitest';
import { exactLineAmount, extendLine, roundLines, unitPrice } from '../src';

describe('unit price', () => {
  it('carries a currency and a unit, at six decimals', () => {
    expect(unitPrice('112.5', 'LKR', 'KGM')).toEqual({ amount: '112.500000', currency: 'LKR', unit: 'KGM' });
    expect(unitPrice('0.335', 'USD', 'H87').amount).toBe('0.335000');
  });

  it('fails closed on unknown codes, numbers and extra decimals', () => {
    expect(() => unitPrice('1', 'XXX', 'KGM')).toThrow(/Unknown currency/);
    expect(() => unitPrice('1', 'LKR', 'ZZZ')).toThrow(/Unknown unit/);
    expect(() => unitPrice(1 as unknown as string, 'LKR', 'KGM')).toThrow(TypeError);
    expect(() => unitPrice('1.0000001', 'LKR', 'KGM')).toThrow(/at most 6/);
  });
});

describe('extendLine', () => {
  it('prices a quantity in the unit of the price and rounds once to the currency', () => {
    expect(extendLine(quantity('2.5', 'KGM'), unitPrice('120', 'LKR', 'KGM'), 'half-up')).toEqual({
      amount: '300.00',
      currency: 'LKR',
    });
    expect(extendLine(quantity('3', 'H87'), unitPrice('0.335', 'USD', 'H87'), 'half-up').amount).toBe('1.01');
    expect(extendLine(quantity('3', 'H87'), unitPrice('0.335', 'USD', 'H87'), 'half-even').amount).toBe('1.00');
    expect(extendLine(quantity('1.5', 'KGM'), unitPrice('100', 'JPY', 'KGM'), 'half-even').amount).toBe('150');
  });

  it('refuses a price per a different unit, so a per-kilogram price never meets a piece count', () => {
    expect(() => extendLine(quantity('2', 'KGM'), unitPrice('120', 'LKR', 'NAR'), 'half-up')).toThrow(
      /quantity is in KGM but the price is per NAR/,
    );
    expect(() => extendLine(quantity('1500', 'GRM'), unitPrice('120', 'LKR', 'KGM'), 'half-up')).toThrow(
      /Convert the quantity to KGM/,
    );
  });

  it('gives the exact amount for per-document rounding', () => {
    const lines = [
      exactLineAmount(quantity('3', 'H87'), unitPrice('0.125', 'USD', 'H87')),
      exactLineAmount(quantity('1', 'H87'), unitPrice('0.125', 'USD', 'H87')),
    ];
    expect(lines).toEqual(['0.375', '0.125']);
    expect(roundLines(lines, 'USD', { scope: 'document', mode: 'half-up' }).total).toBe('0.50');
  });
});
