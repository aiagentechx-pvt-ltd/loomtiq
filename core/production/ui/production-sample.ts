import type { Recipe, RequestableItem } from '@loomtiq/contracts';

const sampleId = (suffix: string) => `0199c1a0-5b20-7abc-8def-${suffix.padStart(12, '0')}`;

export const productionSampleIds = {
  mixRecipe: sampleId('a1'),
  kitRecipe: sampleId('a2'),
  mixPublishedVersion: sampleId('e1'),
  mixItem: sampleId('b1'),
  kitItem: sampleId('b2'),
  author: sampleId('c1'),
  otherAuthor: sampleId('c2'),
} as const;

const mixItem = { id: productionSampleIds.mixItem, code: 'MIX-10', name: 'Base mix' };
const kitItem = { id: productionSampleIds.kitItem, code: 'KIT-01', name: 'Starter kit' };
const kitLarge = { id: sampleId('d1'), code: 'KIT-01-L', label: 'Large' };
const powder = { id: sampleId('b3'), code: 'POW-01', name: 'Fine powder' };
const liquid = { id: sampleId('b4'), code: 'LIQ-02', name: 'Carrier liquid' };
const trimmings = { id: sampleId('b5'), code: 'TRM-01', name: 'Trimmings' };
const box = { id: sampleId('b6'), code: 'BOX-03', name: 'Folding box' };

const author = { id: productionSampleIds.author, name: 'Author One' };
const otherAuthor = { id: productionSampleIds.otherAuthor, name: 'Author Two' };

const tolerance = (underPercent: string, overPercent: string) => ({ underPercent, overPercent });
const noLink = { linkAttributeKey: null, linkRule: null };

const mixRecipe: Recipe = {
  recipeId: productionSampleIds.mixRecipe,
  outputItem: mixItem,
  outputVariant: null,
  versions: [
    {
      recipeVersionId: sampleId('e2'),
      versionNumber: 2,
      version: 1,
      status: 'draft',
      createdBy: author,
      createdAt: '2026-12-02T08:30:00.000Z',
      basis: 'by_percentage',
      batchUnit: 'KGM',
      lines: [
        {
          lineNo: 1,
          item: powder,
          variant: null,
          stage: 'First mix',
          tolerance: tolerance('1', '2.5'),
          percentage: '62.5',
          balance: false,
          ...noLink,
        },
        {
          lineNo: 2,
          item: liquid,
          variant: null,
          stage: 'Second mix',
          tolerance: tolerance('0', '1'),
          percentage: '37.5',
          balance: true,
          linkAttributeKey: 'solid_share',
          linkRule: 'multiply',
        },
      ],
      outputs: [
        { role: 'main', item: mixItem, variant: null, expected: { kind: 'share', percent: '98' } },
        {
          role: 'by_product',
          item: trimmings,
          variant: null,
          expected: { kind: 'share', percent: '1.5' },
        },
      ],
    },
    {
      recipeVersionId: productionSampleIds.mixPublishedVersion,
      versionNumber: 1,
      version: 2,
      status: 'published',
      createdBy: otherAuthor,
      createdAt: '2026-11-10T06:00:00.000Z',
      basis: 'by_percentage',
      batchUnit: 'KGM',
      lines: [
        {
          lineNo: 1,
          item: powder,
          variant: null,
          stage: null,
          tolerance: tolerance('1', '1'),
          percentage: '100',
          balance: false,
          ...noLink,
        },
      ],
      outputs: [
        { role: 'main', item: mixItem, variant: null, expected: { kind: 'share', percent: '97' } },
      ],
    },
  ],
};

const kitRecipe: Recipe = {
  recipeId: productionSampleIds.kitRecipe,
  outputItem: kitItem,
  outputVariant: kitLarge,
  versions: [
    {
      recipeVersionId: sampleId('e3'),
      versionNumber: 1,
      version: 1,
      status: 'draft',
      createdBy: otherAuthor,
      createdAt: '2026-12-03T09:00:00.000Z',
      basis: 'by_quantity',
      baseBatch: { value: '1', unit: 'H87' },
      lines: [
        {
          lineNo: 1,
          item: mixItem,
          variant: null,
          stage: null,
          tolerance: tolerance('0', '2'),
          quantity: { value: '4.25', unit: 'KGM' },
          ...noLink,
        },
        {
          lineNo: 2,
          item: box,
          variant: null,
          stage: null,
          tolerance: tolerance('0', '0'),
          quantity: { value: '1', unit: 'H87' },
          ...noLink,
        },
      ],
      outputs: [
        {
          role: 'main',
          item: kitItem,
          variant: kitLarge,
          expected: { kind: 'quantity', quantity: { value: '1', unit: 'H87' } },
        },
      ],
    },
  ],
};

export const sampleRecipes: readonly Recipe[] = [mixRecipe, kitRecipe];

/** What a search of the items finds in the stories and the specs. */
export const sampleItems: readonly RequestableItem[] = [
  { itemId: mixItem.id, code: mixItem.code, name: mixItem.name, baseUnit: 'KGM', variants: [] },
  {
    itemId: kitItem.id,
    code: kitItem.code,
    name: kitItem.name,
    baseUnit: 'H87',
    variants: [kitLarge],
  },
  { itemId: powder.id, code: powder.code, name: powder.name, baseUnit: 'KGM', variants: [] },
  { itemId: liquid.id, code: liquid.code, name: liquid.name, baseUnit: 'KGM', variants: [] },
  { itemId: box.id, code: box.code, name: box.name, baseUnit: 'H87', variants: [] },
];

export const sampleUnits = [
  { value: 'KGM', label: 'kg' },
  { value: 'H87', label: 'piece' },
  { value: 'LTR', label: 'L' },
];
