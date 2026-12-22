import { describe, expect, it } from 'vitest';
import { readReprintReasons } from '../application/read-reprint-reasons';

const reasons = () => [{ code: 'label_missing', messageKey: 'pack.sample.label_missing' }];

describe('PRT-06b reprint reasons read', () => {
  it('PRT-06b gives each reason the English words the host resolved', () => {
    const labels = new Map([['label_missing', 'Label is missing']]);
    expect(readReprintReasons(reasons, labels)).toEqual([
      { code: 'label_missing', messageKey: 'pack.sample.label_missing', label: 'Label is missing' },
    ]);
  });

  it('PRT-06b gives the code as the label when the host gave no words', () => {
    expect(readReprintReasons(reasons).map((reason) => reason.label)).toEqual(['label_missing']);
  });
});
