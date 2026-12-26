import { translate, type MessageValues } from '../i18n/translate';
import type { MessageKey } from '../i18n/en';
import { describe, expect, it } from 'vitest';
import { durationText } from './duration-text';

const t = (key: MessageKey, values?: MessageValues) => translate(key, values);

describe('duration text', () => {
  it.each([
    [59, '0 min'],
    [2520, '42 min'],
    [3600, '1 h 0 min'],
    [11_100, '3 h 5 min'],
  ])('#2011 TC5 says %i seconds as %s', (seconds, words) => {
    expect(durationText(t, seconds)).toBe(words);
  });
});
