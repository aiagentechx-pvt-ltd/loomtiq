import type { Meta, StoryObj } from '@storybook/react-vite';
import { LookupSelect } from '../components/fields';

const meta = { title: 'LookupSelect', component: LookupSelect } satisfies Meta<typeof LookupSelect>;
export default meta;
type Story = StoryObj<typeof meta>;
const options = [{ value: 'harbour', label: 'Harbour & Co' }];
export const Options: Story = {
  args: { labelKey: 'form.field.customer', name: 'customer', options },
};
export const Loading: Story = {
  args: { labelKey: 'form.field.customer', name: 'customer', options: [], loading: true },
};
export const RestrictedNote: Story = {
  args: { labelKey: 'form.field.customer', name: 'customer', options, restrictedCount: 2 },
};
const serverOptions = [
  { value: 'storage-a1', label: 'STO-A1' },
  { value: 'storage-a2', label: 'STO-A2' },
];
const noop = () => undefined;
export const Searching: Story = {
  args: {
    labelKey: 'form.field.customer',
    name: 'customer',
    options: [],
    loading: true,
    onSearch: noop,
  },
};
export const ServerOptions: Story = {
  args: {
    labelKey: 'form.field.customer',
    name: 'customer',
    options: serverOptions,
    onSearch: noop,
  },
};
export const MoreAvailable: Story = {
  args: {
    labelKey: 'form.field.customer',
    name: 'customer',
    options: serverOptions,
    onSearch: noop,
    hasMore: true,
    onLoadMore: noop,
  },
};
