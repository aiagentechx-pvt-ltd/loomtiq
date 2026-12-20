import { describe, expect, it } from 'vitest';
import { quantityText, textOrDash, unitSymbol } from './quantity-text';

describe('quantity text', () => {
  it('UI-T01 TC1 shows a dash for a null quantity and the value with its unit otherwise', () => {
    expect(quantityText(null)).toBe('—');
    expect(quantityText({ value: '12.500', unit: 'MTR' })).toBe('12.5 m');
  });

  it('UI-T01 shows the catalogue short label for a standard unit and the raw code otherwise', () => {
    expect(unitSymbol('H87')).toBe('pcs');
    expect(unitSymbol('KGM')).toBe('kg');
    expect(quantityText({ value: '10', unit: 'H87' })).toBe('10 pcs');
    expect(unitSymbol('PCS')).toBe('PCS');
    expect(quantityText({ value: '100.000', unit: 'PCS' })).toBe('100 PCS');
  });

  it('KIT-13 TC1 drops trailing zeros after the point and keeps every non-zero digit', () => {
    expect(quantityText({ value: '11.500000', unit: 'PCE' })).toBe('11.5 PCE');
    expect(quantityText({ value: '24.000000', unit: 'MTR' })).toBe('24 m');
    expect(quantityText({ value: '0.000100', unit: 'KGM' })).toBe('0.0001 kg');
    expect(quantityText({ value: '0.000000', unit: 'KGM' })).toBe('0 kg');
    expect(quantityText({ value: '-0.000000', unit: 'KGM' })).toBe('0 kg');
    expect(quantityText({ value: '0.1234567', unit: 'KGM' })).toBe('0.1234567 kg');
  });

  it('KIT-13 TC2 groups the digits with the locale and stays exact beyond double precision', () => {
    expect(quantityText({ value: '1200.000000', unit: 'MTR' })).toBe('1,200 m');
    expect(quantityText({ value: '1200', unit: 'MTR' })).toBe('1,200 m');
    expect(quantityText({ value: '14820.500000', unit: 'KGM' })).toBe('14,820.5 kg');
    expect(quantityText({ value: '+1200', unit: 'KGM' })).toBe('+1,200 kg');
    expect(quantityText({ value: '-1200.500000', unit: 'KGM' })).toBe('-1,200.5 kg');
    expect(quantityText({ value: '-0', unit: 'KGM' })).toBe('0 kg');
    expect(quantityText({ value: '12345678901234567.100000', unit: 'KGM' })).toBe(
      '12,345,678,901,234,567.1 kg',
    );
  });

  it('UI-T01 TC1 shows a dash for a missing or empty text', () => {
    expect(textOrDash(null)).toBe('—');
    expect(textOrDash('')).toBe('—');
    expect(textOrDash('Lot 7')).toBe('Lot 7');
  });
});
