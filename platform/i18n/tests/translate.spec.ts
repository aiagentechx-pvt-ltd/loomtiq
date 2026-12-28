import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from '../src/en';
import { translate as translateEnglish } from '../src/english';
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
  it('#1290 TC3 each of the five languages has its own greeting for morning, afternoon and evening', () => {
    const greetings = ['en', ...Object.keys(translatedCatalogues)].flatMap((code) => [
      translate('shell.home.greeting.morning', { name: 'Ravi' }, code),
      translate('shell.home.greeting.afternoon', { name: 'Ravi' }, code),
      translate('shell.home.greeting.evening', { name: 'Ravi' }, code),
    ]);
    expect(new Set(greetings).size).toBe(15);
  });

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

  it('#2228 TC2 the English entry gives the same words as the full one', () => {
    expect(translateEnglish('scan.label')).toBe(translate('scan.label'));
    expect(translateEnglish('floor.status.unit', { unit: 'P03' })).toBe(
      translate('floor.status.unit', { unit: 'P03' }),
    );
  });
});
