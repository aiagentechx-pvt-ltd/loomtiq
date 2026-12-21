import { describe, expect, it } from 'vitest';
import { en } from '../src/en';

describe('English catalogue wording', () => {
  it('#791 INB-F1 TC1 has no value that says ERP, because product words say "connected system"', () => {
    const valuesWithErp = Object.entries(en).filter(([, value]) => /\bERPs?\b/i.test(value));

    expect(valuesWithErp).toEqual([]);
  });
});
