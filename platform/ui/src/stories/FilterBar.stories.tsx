import type { Meta, StoryObj } from '@storybook/react-vite';
import { FilterBar } from '../components/list';
import { LIST_SEARCH_DEBOUNCE_MS } from '../patterns/list-query';

const meta = {
  title: 'FilterBar',
  component: FilterBar,
  parameters: {
    docs: {
      description: {
        component: `The field updates on each change. ListPage waits ${LIST_SEARCH_DEBOUNCE_MS} ms before loading.`,
      },
    },
  },
} satisfies Meta<typeof FilterBar>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SearchOnly: Story = { args: {} };
export const Chips: Story = {
  args: {
    chips: [
      { key: 'customer', labelKey: 'list.filter.customer' },
      { key: 'process', labelKey: 'list.filter.process' },
    ],
  },
};
export const Clear: Story = {
  args: { showClear: true, chips: [{ key: 'customer', labelKey: 'list.filter.customer' }] },
};
