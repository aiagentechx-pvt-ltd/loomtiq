import { describe, expect, it } from 'vitest';
import { en } from '@loomtiq/i18n';
import { UNITS } from '@loomtiq/quantity';
import { unitOptions } from './characteristic-units';

describe('the unit a reading is typed in', () => {
  it('#1980 has a symbol in the catalogue for every standard unit', () => {
    const withoutSymbol = Object.keys(UNITS).filter(
      (code) => !Object.hasOwn(en, `unit.symbol.${code}`),
    );

    expect(withoutSymbol).toEqual([]);
  });

  it('#1980 offers viscosity in its symbols, and names the missing unit of a scale', () => {
    expect(unitOptions('C24')).toEqual([
      { value: 'C24', label: 'mPa·s' },
      { value: 'C7', label: 'cP' },
    ]);
    expect(unitOptions('C62')).toEqual([{ value: 'C62', label: 'no unit' }]);
  });
});
