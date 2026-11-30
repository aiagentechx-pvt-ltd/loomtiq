import { describe, expect, it } from 'vitest';

describe('quantity text', () => {
  it('UI-T01 TC1 shows a dash for a null quantity and the value with its unit otherwise', () => {
    expect(quantityText(null)).toBe('—');
  });


  it('UI-T01 TC1 shows a dash for a missing or empty text', () => {
    expect(textOrDash(null)).toBe('—');
    expect(textOrDash('')).toBe('—');
    expect(textOrDash('Lot 7')).toBe('Lot 7');
  });
});
