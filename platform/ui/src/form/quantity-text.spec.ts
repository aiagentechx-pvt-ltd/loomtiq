import { describe, expect, it } from 'vitest';
import { quantityText, textOrDash, unitSymbol } from './quantity-text';

describe('quantity text', () => {
  it('UI-T01 TC1 shows a dash for a null quantity and the value with its unit otherwise', () => {
    expect(quantityText(null)).toBe('—');
    expect(quantityText({ value: '12.500', unit: 'MTR' })).toBe('12.500 m');
  });

  it('UI-T01 shows the catalogue short label for a standard unit and the raw code otherwise', () => {
    expect(unitSymbol('H87')).toBe('pcs');
    expect(unitSymbol('KGM')).toBe('kg');
    expect(quantityText({ value: '10', unit: 'H87' })).toBe('10 pcs');
    expect(unitSymbol('PCS')).toBe('PCS');
    expect(quantityText({ value: '100.000', unit: 'PCS' })).toBe('100.000 PCS');
  });

  it('UI-T01 TC1 shows a dash for a missing or empty text', () => {
    expect(textOrDash(null)).toBe('—');
    expect(textOrDash('')).toBe('—');
    expect(textOrDash('Lot 7')).toBe('Lot 7');
  });
});
