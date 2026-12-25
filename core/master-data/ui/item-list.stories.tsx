import type { Meta, StoryObj } from '@storybook/react-vite';
import { ItemList } from './item-list';
import { sampleDefinitions, sampleItem, sampleItems, sampleUnits } from './item-sample';
import { MemoryItemApi } from './memory-item-api';

const ignore = () => undefined;

const meta = {
  title: 'Items/List',
  component: ItemList,
  args: {
    api: new MemoryItemApi(sampleItems, sampleDefinitions),
    units: sampleUnits,
    canSave: true,
    canEdit: true,
    onCreate: ignore,
    onOpen: ignore,
  },
} satisfies Meta<typeof ItemList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithClasses: Story = {};

/** An edition whose packs define no classes shows a plain list. */
export const WithoutClasses: Story = {
  args: {
    api: new MemoryItemApi([sampleItem(1), sampleItem(2)], { classes: [], attributes: [] }),
  },
};

export const ViewOnly: Story = { args: { canSave: false, canEdit: false } };

export const Empty: Story = { args: { api: new MemoryItemApi([], sampleDefinitions) } };
