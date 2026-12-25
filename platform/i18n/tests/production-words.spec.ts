import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from '../src/en';

/** Read outside the production screens, by the plan page and the menu. */
const sharedKeys: MessageKey[] = [
  'access.plan.feature.production',
  'nav.production',
  'nav.production.recipes',
  'nav.production.orders',
];
/** The screens put a code from the server behind each prefix, so each code needs its word. */
const codesByPrefix = {
  'production.recipe.status.': ['draft', 'published', 'retired'],
  'production.recipe.basis.': ['by_quantity', 'by_percentage'],
  'production.output.role.': ['main', 'co_product', 'by_product', 'packed'],
  'production.recipe.refused.': [
    'recipe_already_exists',
    'recipe_item_inactive',
    'recipe_main_output_mismatch',
    'recipe_line_unit_mismatch',
    'recipe_version_not_draft',
    'recipe_version_not_published',
    'recipe_publisher_is_author',
  ],
  'production.order.status.': [
    'draft',
    'released',
    'in_progress',
    'completed',
    'closed',
    'cancelled',
  ],
};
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
    const keys = [...sharedKeys, ...productionKeys];
    expect(keys.filter((key) => (words[key] ?? '').trim() === '')).toEqual([]);
  });

  it('#1525 TC3 names no industry in a key or its words', () => {
    const texts = [...sharedKeys, ...productionKeys].map((key) => `${key}: ${words[key]}`);
    expect(texts.filter((text) => industryWords.test(text))).toEqual([]);
  });

  it.each(Object.entries(codesByPrefix))(
    '#1525 TC1 and TC4 has a word for each code behind %s',
    (prefix, codes) => {
      expect(keysAfter(prefix).sort()).toEqual([...codes].sort());
    },
  );

  it('#1525 TC4 words statuses and history reasons without codes', () => {
    const keys = productionKeys.filter(
      (key) => key.startsWith(statusPrefix) || key.startsWith(historyReasonPrefix),
    );
    expect(keysAfter(historyReasonPrefix)).not.toEqual([]);
    expect(keys.filter((key) => !/^[A-Z][a-z, ]+$/.test(words[key] ?? ''))).toEqual([]);
  });
});
