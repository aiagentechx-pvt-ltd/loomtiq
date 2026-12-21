import { bn } from './bn';
import type { Catalogue } from './catalogue';
import { en, type MessageKey, type MessageValues } from './en';
import { hi } from './hi';
import { si } from './si';
import { ta } from './ta';

export type { MessageKey, MessageValues };

export const translatedCatalogues: Partial<Record<string, Catalogue>> = { bn, hi, ta, si };

export function formatMessage(template: string, values?: MessageValues): string {
  if (!values) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}

/** The one message layer. A key a language lacks, and a language with no catalogue, read in English. */
export function translate(key: MessageKey, values?: MessageValues, localeCode = 'en'): string {
  const template = translatedCatalogues[localeCode]?.[key] ?? en[key];
  return formatMessage(template, values);
}
