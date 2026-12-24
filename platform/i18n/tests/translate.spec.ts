import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from '../src/en';
import { translate, translatedCatalogues } from '../src/translate';

const isMessageKey = (key: string): key is MessageKey => key in en;

const placeholdersOf = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();

describe('translated catalogues', () => {
  const [firstCode, ...otherCodes] = Object.keys(translatedCatalogues);
  const keysOf = (code: string) => Object.keys(translatedCatalogues[code] ?? {}).sort();

  it('I18N-floor TC2 every language translates the same keys', () => {
    expect(keysOf(firstCode ?? '').length).toBeGreaterThan(0);
    for (const code of otherCodes) {
      expect(keysOf(code), code).toEqual(keysOf(firstCode ?? ''));
    }
  });

  it('I18N-floor TC2 every translation keeps the English placeholders and is not empty', () => {
    for (const [code, catalogue] of Object.entries(translatedCatalogues)) {
      for (const [key, text] of Object.entries(catalogue ?? {})) {
        expect(text, `${code} ${key}`).not.toBe('');
        expect(isMessageKey(key), `${code} ${key} is not an English key`).toBe(true);
        const english = isMessageKey(key) ? en[key] : '';
        expect(placeholdersOf(text ?? ''), `${code} ${key}`).toEqual(placeholdersOf(english));
      }
    }
  });
});

describe('translate', () => {
  it.each(['en', ...Object.keys(translatedCatalogues)])(
    '#1290 TC3 language %s has its own greeting for morning, afternoon and evening',
    (code) => {
      const greetings = [
        translate('shell.home.greeting.morning', { name: 'Ravi' }, code),
        translate('shell.home.greeting.afternoon', { name: 'Ravi' }, code),
        translate('shell.home.greeting.evening', { name: 'Ravi' }, code),
      ];
      expect(new Set(greetings).size).toBe(3);
    },
  );

  it('I18N-floor TC3 a key a language has reads in that language, with its values filled', () => {
    expect(translate('floor.status.unit', { unit: 'P03' }, 'hi')).toBe('यूनिट P03');
  });

  it('I18N-floor TC3 a key a language lacks reads in English', () => {
    expect(translate('shell.skip', undefined, 'ta')).toBe(en['shell.skip']);
  });

  it('I18N-floor TC3 a language with no catalogue reads in English', () => {
    expect(translate('scan.label', undefined, 'xx')).toBe(en['scan.label']);
  });

  it('I18N-floor TC3 with no language the message reads in English', () => {
    expect(translate('scan.label')).toBe(en['scan.label']);
  });
});
