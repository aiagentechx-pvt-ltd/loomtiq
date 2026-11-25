import { quantity } from '@loomtiq/quantity';
import { toBaseQuantity, type ItemUnits } from '../domain';

const kilogramItem: ItemUnits = { baseUnit: 'KGM', conversions: [], roundMode: 'half-up' };

describe('base quantity', () => {
  it('INV-T06 TC6 keeps a quantity already in the base unit and converts a standard unit exactly', () => {
    expect(toBaseQuantity(quantity('2.5', 'KGM'), kilogramItem)).toEqual({
      baseQuantity: quantity('2.5', 'KGM'),
      tier: 'same',
      factor: '1',
    });
    expect(toBaseQuantity(quantity('1500', 'GRM'), kilogramItem)).toEqual({
      baseQuantity: quantity('1.5', 'KGM'),
      tier: 'standard',
      factor: '0.001',
    });
  });

  it('INV-T06 TC7 uses the item conversion for packs and lets the unit table win where it has a relation', () => {
    const pieceItem: ItemUnits = {
      baseUnit: 'H87',
      conversions: [
        { unit: 'XBX', factor: '12' },
        { unit: 'DZN', factor: '10' },
      ],
      roundMode: 'half-up',
    };

    expect(toBaseQuantity(quantity('3', 'XBX'), pieceItem)).toEqual({
      baseQuantity: quantity('36', 'H87'),
      tier: 'item',
      factor: '12',
    });
    expect(toBaseQuantity(quantity('1', 'DZN'), pieceItem)).toEqual({
      baseQuantity: quantity('12', 'H87'),
      tier: 'standard',
      factor: '12',
    });
  });

  it('INV-T06 TC8 names both units when no conversion exists', () => {
    expect(() => toBaseQuantity(quantity('3', 'XBX'), kilogramItem)).toThrow(/XBX.*KGM/);
  });

  it('INV-T06 TC9 rounds to the base unit decimals with the item round mode', () => {
    const wholePieces = (roundMode: ItemUnits['roundMode']): ItemUnits => ({
      baseUnit: 'H87',
      conversions: [{ unit: 'XBX', factor: '0.5' }],
      roundMode,
    });
    const oneBox = quantity('1', 'XBX');
    const threeBoxes = quantity('3', 'XBX');

    expect(toBaseQuantity(oneBox, wholePieces('half-up')).baseQuantity).toEqual(quantity('1', 'H87'));
    expect(toBaseQuantity(oneBox, wholePieces('half-even')).baseQuantity).toEqual(quantity('0', 'H87'));
    expect(toBaseQuantity(threeBoxes, wholePieces('half-even')).baseQuantity).toEqual(
      quantity('2', 'H87'),
    );
  });
});
