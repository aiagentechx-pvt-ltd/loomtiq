import { inspectionGroups } from '../domain';

const loose = {
  itemId: 'item_a',
  variantId: null,
  lotCode: 'LOT_A',
  handlingUnitCode: null,
  stockKeyId: 'key_a',
};
const drum = (code: string, change: object = {}) => ({
  ...loose,
  handlingUnitCode: code,
  stockKeyId: `key_${code}`,
  ...change,
});

describe('which held output one inspection covers', () => {
  it('#1510 puts the handling units of one lot together', () => {
    const [first, second] = [drum('1'), drum('2')];
    expect(inspectionGroups([first, second])).toEqual([[first, second]]);
  });

  it.each([
    ['lot', { lotCode: 'LOT_B' }],
    ['item', { itemId: 'item_b' }],
    ['variant', { variantId: 'variant_a' }],
  ])('#1510 inspects the handling units of another %s alone', (_what, change) => {
    const [first, second] = [drum('1'), drum('2', change)];
    expect(inspectionGroups([first, second])).toEqual([[first], [second]]);
  });

  it('#1510 puts loose output together only where it lies on one stock key', () => {
    const elsewhere = { ...loose, stockKeyId: 'key_b' };
    expect(inspectionGroups([loose, elsewhere, loose])).toEqual([[loose, loose], [elsewhere]]);
  });

  it('#1510 inspects loose output and handling units of one lot apart', () => {
    expect(inspectionGroups([loose, drum('1')])).toEqual([[loose], [drum('1')]]);
  });
});
