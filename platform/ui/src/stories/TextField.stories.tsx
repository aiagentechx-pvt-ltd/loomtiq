import type { Meta, StoryObj } from '@storybook/react-vite';
import { TextField } from '../components/fields';

const meta = { title: 'TextField', component: TextField } satisfies Meta<typeof TextField>;
export default meta;
type Story = StoryObj<typeof meta>;
const labelKey = 'form.field.code' as const;
export const Empty: Story = { args: { labelKey, name: 'code' } };
export const Filled: Story = { args: { labelKey, name: 'code', value: 'ITM-10428' } };
export const Required: Story = {
  args: { labelKey, name: 'code', required: true, showLegend: true },
};
export const Optional: Story = {
  args: { labelKey: 'form.field.notes', name: 'notes', optional: true },
};
export const Error: Story = {
  args: { labelKey, name: 'code', required: true, errorKey: 'form.cell.error' },
};
export const Disabled: Story = {
  args: { labelKey, name: 'code', value: 'ITM-10428', disabled: true },
};
