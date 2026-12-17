import { describe, expect, it } from 'vitest';
import { availableLocales } from '../src/locales';

describe('availableLocales', () => {
  it('F05b-2 TC2 lists English, the only catalogue that exists, by its own name', () => {
    expect(availableLocales).toEqual([{ code: 'en', nativeName: 'English' }]);
  });
});
