import { describe, expect, it } from 'vitest';
import { en } from '../src/en';
import { translate, translatedCatalogues } from '../src/translate';

describe('lot conversion refusal messages', () => {
  it('#1575 TC1 gives each refusal its text with its values', () => {
    expect(
      translate('inventory.refusal.lotConversionFactorMissing', {
        lot: 'L-9',
        attribute: 'Density',
      }),
    ).toBe('Lot L-9 has no value for Density. Measure it and record the value.');
    expect(
      translate('inventory.refusal.lotConversionRoundsToZero', { quantity: '0.000001 L' }),
    ).toBe(
      '0.000001 L is too small to convert to a whole step of the stock unit. Enter a larger quantity.',
    );
  });

  it('#1575 TC2 says what to do and shows no code name', () => {
    expect(en['inventory.refusal.lotConversionFactorMissing']).toMatch(/\. Measure .+\.$/);
    expect(en['inventory.refusal.lotConversionRoundsToZero']).toMatch(/\. Enter .+\.$/);
    for (const key of [
      'inventory.refusal.lotConversionFactorMissing',
      'inventory.refusal.lotConversionRoundsToZero',
    ] as const) {
      expect(en[key], key).not.toMatch(/[a-z]_[a-z]/);
    }
  });

  it('#1575 TC3 adds no floor key and stays out of the floor languages', () => {
    const keys = Object.keys(en).filter((key) =>
      /lotConversion(FactorMissing|RoundsToZero)/.test(key),
    );

    expect(keys).toEqual([
      'inventory.refusal.lotConversionFactorMissing',
      'inventory.refusal.lotConversionRoundsToZero',
    ]);
    for (const catalogue of Object.values(translatedCatalogues)) {
      for (const key of keys) {
        expect(catalogue).not.toHaveProperty([key]);
      }
    }
  });
});
