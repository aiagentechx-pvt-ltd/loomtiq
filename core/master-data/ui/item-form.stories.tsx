import type { Meta, StoryObj } from '@storybook/react-vite';
import { ItemForm } from './item-form';
import { sampleDefinitions, sampleItem, sampleItems, sampleUnits } from './item-sample';
import { MemoryItemApi } from './memory-item-api';

const ignore = () => undefined;

const meta = {
  title: 'Items/Form',
  component: ItemForm,
  args: {
    api: new MemoryItemApi(sampleItems, sampleDefinitions),
    itemId: null,
    units: sampleUnits,
    canSave: true,
    canEdit: true,
    onSaved: ignore,
    onCancel: ignore,
  },
} satisfies Meta<typeof ItemForm>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NewItem: Story = {};

/** Its class requires values that it does not have yet. */
export const IncompleteItem: Story = { args: { itemId: sampleItem(1).id } };

export const ViewOnly: Story = {
  args: { itemId: sampleItem(1).id, canSave: false, canEdit: false },
};

/** An edition whose packs define neither classes nor attributes. */
export const WithoutAttributes: Story = {
  args: { api: new MemoryItemApi([], { classes: [], attributes: [] }) },
};
