import { exactBaseQuantity } from '../domain';

describe('a quantity in the base unit of its item', () => {
  it('#1504 takes what is entered in the base unit as it is', () => {
    const entered = { value: '36.505', unit: 'KGM' };
    expect(exactBaseQuantity(entered, 'KGM')).toBe(entered);
    const inBags = { value: '3', unit: 'XBG' };
    expect(exactBaseQuantity(inBags, 'XBG')).toBe(inBags);
  });

  it('#1504 converts a figure that comes out exactly', () => {
    expect(exactBaseQuantity({ value: '36500', unit: 'GRM' }, 'KGM')).toEqual({
      value: '36.5',
      unit: 'KGM',
    });
  });

  it.each([
    ['would be rounded', { value: '1', unit: 'LBR' }],
    ['is of another kind', { value: '1', unit: 'LTR' }],
    ['is in a unit without a factor', { value: '1', unit: 'XBG' }],
  ])('#1504 gives nothing for a figure that %s', (_case, entered) => {
    expect(exactBaseQuantity(entered, 'KGM')).toBeNull();
  });

  it('#1507 gives nothing for a figure with more digits than a quantity may have', () => {
    const largest = { value: '99999999999', unit: 'TNE' };
    expect(exactBaseQuantity(largest, 'KGM')).toEqual({ value: '99999999999000', unit: 'KGM' });
    expect(exactBaseQuantity({ value: '100000000000', unit: 'TNE' }, 'KGM')).toBeNull();
  });
});
