import { describe, expect, it } from 'vitest';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { en } from '@loomtiq/ui/shell';
import { purchasingErrorKey } from './purchasing-error-messages';

describe('purchasing error catalogue', () => {
  it.each(Object.values(purchasingCommandErrors).map(({ code }) => code))(
    '#38 TC8 %s has a catalogue message',
    (code) => {
      const key = purchasingErrorKey(code);

      expect(key).toBe(`purchasing.error.${code}`);
      expect(key === null ? '' : en[key]).not.toBe('');
    },
  );

  it('#38 TC8 a code outside the catalogue has no message', () => {
    expect(purchasingErrorKey('WRITE-001')).toBeNull();
  });
});
