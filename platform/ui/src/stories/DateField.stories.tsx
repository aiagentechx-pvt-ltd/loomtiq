import type { Meta, StoryObj } from '@storybook/react-vite';
import { DateField } from '../components/fields';

const meta = { title: 'DateField', component: DateField } satisfies Meta<typeof DateField>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = { args: { labelKey: 'form.field.effectiveFrom', name: 'effective' } };
export const Value: Story = {
  args: {
    labelKey: 'form.field.effectiveFrom',
    name: 'effective',
    value: '2026-10-26T03:44:00.000Z',
  },
};
