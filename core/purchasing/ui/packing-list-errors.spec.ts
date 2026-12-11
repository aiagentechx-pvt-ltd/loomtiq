import { describe, expect, it } from 'vitest';
import { packingListErrors } from '@loomtiq/contracts';
import { en } from '@loomtiq/ui/shell';

describe('packing list error catalogue', () => {
  it('PUR-T10f TC8 every packingListErrors code has a purchasing.error key', () => {
    for (const error of Object.values(packingListErrors)) {
      expect(en).toHaveProperty(`purchasing.error.${error.code}`);
      expect(en[`purchasing.error.${error.code}` as keyof typeof en]).not.toEqual('');
    }
  });
});
