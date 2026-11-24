import type { Meta, StoryObj } from '@storybook/react-vite';
import { NumberField } from '../components/fields';

const meta = { title: 'NumberField', component: NumberField } satisfies Meta<typeof NumberField>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Integer: Story = { args: { labelKey: 'form.field.quantity', name: 'qty', value: 12 } };
export const DerivedReadOnly: Story = {
  args: { labelKey: 'form.number.derived', name: 'cbm', value: 1.2, derived: true },
};
