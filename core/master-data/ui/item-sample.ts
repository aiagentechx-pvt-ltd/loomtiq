import type { ItemDefinitions, ItemListRow } from '@loomtiq/contracts';
import type { ItemUnit } from './item-list';

const UNIT_KG = '0199b2a0-7c31-7abc-8def-000000000901';

export const sampleUnits: readonly ItemUnit[] = [{ id: UNIT_KG, code: 'KG' }];

export const sampleDefinitions: ItemDefinitions = {
  classes: [
    { code: 'class_a', label: 'Class A', required: ['attr_text'] },
    { code: 'class_b', label: 'Class B', required: [] },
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
  ],
};

export function sampleItem(number: number, changes: Partial<ItemListRow> = {}): ItemListRow {
  return {
    id: `0199b2a0-7c31-7abc-8def-${String(number).padStart(12, '0')}`,
    code: `ITEM-${String(number).padStart(3, '0')}`,
    name: `Item ${String(number)}`,
    baseUnitId: UNIT_KG,
    itemClass: null,
    active: true,
    version: 1,
    attributes: [],
    missingAttributes: [],
    ...changes,
  };
}

export const sampleItems: readonly ItemListRow[] = [
  sampleItem(1, { itemClass: 'class_a', missingAttributes: ['attr_text'] }),
  sampleItem(2, { itemClass: 'class_b' }),
  sampleItem(3),
  sampleItem(4, { active: false }),
];
