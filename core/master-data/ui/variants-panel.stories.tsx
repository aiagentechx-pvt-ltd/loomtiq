import type { Meta, StoryObj } from '@storybook/react-vite';
import { sampleDefinitions, sampleItem, sampleVariant } from './item-sample';
import { MemoryItemApi } from './memory-item-api';
import { VariantsPanel } from './variants-panel';

const item = sampleItem(1, {
  itemClass: 'class_c',
  attributes: [
    { code: 'attr_choice', from: 'item', valueType: 'enumerated', value: 'choice_1', unit: null },
  ],
});
const variants = [
  sampleVariant(1, {
    sku: 'SKU-1',
    attributes: [
      { code: 'attr_variant', from: 'variant', valueType: 'text', value: 'Own text', unit: null },
      {
        code: 'attr_choice',
        from: 'variant',
        valueType: 'enumerated',
        value: 'choice_2',
        unit: null,
      },
    ],
  }),
  sampleVariant(2, { active: false }),
];

const meta = {
  title: 'Items/Variants',
  component: VariantsPanel,
  args: {
    api: new MemoryItemApi([item], sampleDefinitions, variants),
    itemId: item.id,
    canSave: true,
    canEdit: true,
  },
} satisfies Meta<typeof VariantsPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithVariants: Story = {};

export const ViewOnly: Story = { args: { canSave: false, canEdit: false } };

export const Empty: Story = { args: { api: new MemoryItemApi([item], sampleDefinitions) } };
