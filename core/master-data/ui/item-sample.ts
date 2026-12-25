import type {
  CreateItemInput,
  ItemDefinitions,
  ItemDetail,
  ItemVariantDetail,
} from '@loomtiq/contracts';
import type { ItemUnit } from './item-list';

const UNIT_KG = '0199b2a0-7c31-7abc-8def-000000000901';
export const SAMPLE_USER = '0199b2a0-7c31-7abc-8def-000000000902';

export const sampleUnits: readonly ItemUnit[] = [{ id: UNIT_KG, code: 'KG' }];

export const sampleDefinitions: ItemDefinitions = {
  classes: [
    { code: 'class_a', label: 'Class A', required: ['attr_text', 'attr_decimal'] },
    { code: 'class_b', label: 'Class B', required: [] },
    { code: 'class_c', label: 'Class C', required: ['attr_variant', 'attr_choice'] },
  ],
  attributes: [
    {
      code: 'attr_text',
      label: 'Text attribute',
      appliesTo: ['item'],
      valueType: 'text',
      unit: null,
      allowedValues: [],
    },
    {
      code: 'attr_decimal',
      label: 'Decimal attribute',
      appliesTo: ['item'],
      valueType: 'decimal',
      unit: 'KG',
      allowedValues: [],
    },
    {
      code: 'attr_date',
      label: 'Date attribute',
      appliesTo: ['item'],
      valueType: 'date',
      unit: null,
      allowedValues: [],
    },
    {
      code: 'attr_choice',
      label: 'Choice attribute',
      appliesTo: ['item', 'variant'],
      valueType: 'enumerated',
      unit: null,
      allowedValues: [
        { value: 'choice_1', label: 'Choice one' },
        { value: 'choice_2', label: 'Choice two' },
      ],
    },
    {
      code: 'attr_boolean',
      label: 'Yes or no attribute',
      appliesTo: ['item'],
      valueType: 'boolean',
      unit: null,
      allowedValues: [],
    },
    {
      code: 'attr_variant',
      label: 'Variant attribute',
      appliesTo: ['variant'],
      valueType: 'text',
      unit: null,
      allowedValues: [],
    },
  ],
};

export function sampleItem(number: number, changes: Partial<ItemDetail> = {}): ItemDetail {
  return {
    id: `0199b2a0-7c31-7abc-8def-${String(number).padStart(12, '0')}`,
    code: `ITEM-${String(number).padStart(3, '0')}`,
    name: `Item ${String(number)}`,
    baseUnitId: UNIT_KG,
    baseDecimals: 3,
    roundMode: 'half-up',
    itemClass: null,
    active: true,
    version: 1,
    createdAt: '2026-10-26T03:44:00.000Z',
    createdBy: SAMPLE_USER,
    updatedAt: '2026-10-26T03:44:00.000Z',
    updatedBy: SAMPLE_USER,
    attributes: [],
    ...changes,
  };
}

export const sampleItems: readonly ItemDetail[] = [
  sampleItem(1, { itemClass: 'class_a' }),
  sampleItem(2, { itemClass: 'class_b' }),
  sampleItem(3),
  sampleItem(4, { active: false }),
];

/** What a chosen item file holds in the sample store: the codes of the first two sample items. */
export const sampleFileItems: readonly CreateItemInput[] = [sampleItem(1), sampleItem(2)].map(
  ({ code, name, baseUnitId, baseDecimals, roundMode }) => ({
    code,
    name,
    baseUnitId,
    baseDecimals,
    roundMode,
  }),
);

export function sampleVariant(
  number: number,
  changes: Partial<ItemVariantDetail> = {},
): ItemVariantDetail {
  const { createdAt, createdBy, updatedAt, updatedBy } = sampleItem(number);
  return {
    id: `0199b2a0-7c31-7abc-8def-0000000008${String(number).padStart(2, '0')}`,
    itemId: sampleItem(1).id,
    code: `V-${String(number)}`,
    label: `Variant ${String(number)}`,
    sku: null,
    gtin: null,
    active: true,
    version: 1,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
    attributes: [],
    ...changes,
  };
}
