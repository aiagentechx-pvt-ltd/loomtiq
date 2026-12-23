import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Checkbox, Select } from './controls';
import { TextField } from './fields';
import { LockedFields } from './locked-fields';

afterEach(cleanup);

describe('locked fields', () => {
  it.each([
    ['turns every control inside off when locked', true],
    ['leaves every control inside on when not locked', false],
  ])('#975 TC3 %s', (_, isLocked) => {
    render(
      <LockedFields isLocked={isLocked}>
        <TextField labelKey="form.field.name" name="name" value="" />
        <Checkbox checked={false}>{'Seal checked'}</Checkbox>
        <Select aria-label="Unit" options={[{ value: 'KGM', label: 'kg' }]} />
      </LockedFields>,
    );

    for (const control of [
      screen.getByRole('textbox'),
      screen.getByRole('checkbox'),
      screen.getByRole('combobox', { name: 'Unit' }),
    ]) {
      expect(control.matches(':disabled')).toBe(isLocked);
    }
  });
});
