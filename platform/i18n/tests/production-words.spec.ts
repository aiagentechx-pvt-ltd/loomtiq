import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from '../src/en';

/** Read outside the production screens: by the plan page, the menu and the status labels. */
const namedKeys: MessageKey[] = [
  'access.plan.feature.production',
  'nav.production',
  'nav.production.recipes',
  'nav.production.orders',
];
const orderStatuses = ['draft', 'released', 'in_progress', 'completed', 'closed', 'cancelled'];
const statusPrefix = 'production.order.status.';
const historyReasonPrefix = 'production.order.history.reason.';
const industryWords =
  /apparel|garment|fabric|paint|coating|pigment|resin|solvent|tint|brew|pharma/i;

const words: Record<string, string> = en;
const productionKeys = Object.keys(en).filter((key) => key.startsWith('production.'));
const keysAfter = (prefix: string) =>
  productionKeys.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));

describe('English words of production', () => {
  it('#1525 TC1 has the plan feature, the menu and every production word', () => {
    expect(productionKeys.length).toBeGreaterThan(0);
    const keys = [...namedKeys, ...productionKeys];
    expect(keys.filter((key) => (words[key] ?? '').trim() === '')).toEqual([]);
  });

  it('#1525 TC3 names no industry in a key or its words', () => {
    const texts = [...namedKeys, ...productionKeys].map((key) => `${key}: ${words[key]}`);
    expect(texts.filter((text) => industryWords.test(text))).toEqual([]);
  });

  it('#1525 TC4 words the six statuses of an order', () => {
    expect(keysAfter(statusPrefix).sort()).toEqual([...orderStatuses].sort());
  });

  it('#1525 TC4 words statuses and history reasons without codes', () => {
    const keys = productionKeys.filter(
      (key) => key.startsWith(statusPrefix) || key.startsWith(historyReasonPrefix),
    );
    expect(keysAfter(historyReasonPrefix)).not.toEqual([]);
    expect(keys.filter((key) => !/^[A-Z][a-z ]+$/.test(words[key] ?? ''))).toEqual([]);
  });
});
