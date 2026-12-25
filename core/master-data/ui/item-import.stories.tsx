import type { Meta, StoryObj } from '@storybook/react-vite';
import { ItemImport } from './item-import';
import { sampleDefinitions, sampleFileItems, sampleItems } from './item-sample';
import { MemoryItemApi } from './memory-item-api';

const meta = {
  title: 'Items/Import',
  component: ItemImport,
  args: {
    api: new MemoryItemApi([], sampleDefinitions, [], sampleFileItems),
    canSave: true,
    onOpenList: () => undefined,
  },
} satisfies Meta<typeof ItemImport>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Any .csv or .xlsx file stands for the sample items. */
export const NewItems: Story = {};

/** The items of the file already exist. */
export const ExistingItems: Story = {
  args: { api: new MemoryItemApi(sampleItems, sampleDefinitions, [], sampleFileItems) },
};

export const WithoutAccess: Story = { args: { canSave: false } };
