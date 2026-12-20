import { describe, expect, it } from 'vitest';
import { tileFigure } from './worklist-tile-figures';

describe('worklist tile figures', () => {
  it('INS-U5 TC7 maps an unknown count to null and a known zero to "0"', () => {
    expect(tileFigure([], 'awaiting_decision')).toBeNull();
    expect(tileFigure([{ state: 'ready', count: 4 }], 'awaiting_decision')).toBeNull();
    expect(tileFigure([{ state: 'awaiting_decision', count: 0 }], 'awaiting_decision')).toBe('0');
    expect(tileFigure([{ state: 'awaiting_decision', count: 12 }], 'awaiting_decision')).toBe('12');
  });
});
