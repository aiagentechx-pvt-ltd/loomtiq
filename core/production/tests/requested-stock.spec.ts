import { requestedStock } from '../domain';

const kilograms = (value: string) => ({ value, unit: 'KGM' });
const line = (itemId: string, value: string | null, variantId: string | null = null) => ({
  itemId,
  variantId,
  upperLimit: value === null ? null : kilograms(value),
});

describe('the stock an order asks for', () => {
  it('#1500 TC2 adds the upper limits of one item together, and keeps its variants apart', () => {
    const lines = [line('a', '404.000'), line('b', '5.5'), line('a', '50.5'), line('a', '1', 'v')];
    expect(requestedStock(lines)).toEqual([
      { itemId: 'a', variantId: null, quantity: kilograms('454.5') },
      { itemId: 'b', variantId: null, quantity: kilograms('5.5') },
      { itemId: 'a', variantId: 'v', quantity: kilograms('1') },
    ]);
  });

  it('#1500 asks for nothing on a linked line, and nothing of a limit of zero', () => {
    expect(requestedStock([line('a', null), line('b', '0.000')])).toEqual([]);
  });
});
