import { describe, expect, it } from 'vitest';
import { availableLocales } from '../src/locales';

describe('availableLocales', () => {
  it('I18N-floor TC1 lists English, Bengali, Hindi, Tamil and Sinhala by their own names', () => {
    expect(availableLocales).toEqual([
      { code: 'en', nativeName: 'English' },
      { code: 'bn', nativeName: 'বাংলা' },
      { code: 'hi', nativeName: 'हिन्दी' },
      { code: 'ta', nativeName: 'தமிழ்' },
      { code: 'si', nativeName: 'සිංහල' },
    ]);
  });
});
