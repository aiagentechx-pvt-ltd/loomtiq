import { describe, expect, it } from 'vitest';
import { closeRestErrors, entryDecimalsErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import { en } from '@loomtiq/ui/shell';
import { purchasingErrorKey } from './purchasing-error-messages';

describe('purchasing error catalogue', () => {
  const catalogued = [
    ...Object.values(purchasingCommandErrors),
    ...Object.values(entryDecimalsErrors),
    ...Object.values(closeRestErrors),
  ];

  it.each(catalogued.map(({ code }) => code))('#38 TC8 %s has a catalogue message', (code) => {
    const key = purchasingErrorKey(code);

    expect(key).toBe(`purchasing.error.${code}`);
    expect(key === null ? '' : en[key]).not.toBe('');
  });

  it.each([
    'approval_required',
    'same_person_approval',
    'rest_does_not_match',
    'rest_reason_unknown',
    'nothing_still_expected',
    'expected_receipt_in_use',
  ])('#2112 TC8 a refused closing for %s has a catalogue message', (code) => {
    expect(purchasingErrorKey(code)).toBe(`purchasing.error.${code}`);
  });

  it('#38 TC8 a code outside the catalogue has no message', () => {
    expect(purchasingErrorKey('WRITE-001')).toBeNull();
  });
});
