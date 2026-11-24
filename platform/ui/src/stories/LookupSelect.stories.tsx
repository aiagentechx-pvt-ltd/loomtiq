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
