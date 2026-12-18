import type { Meta, StoryObj } from '@storybook/react-vite';
import { NumberField } from '../components/fields';

const meta = { title: 'NumberField', component: NumberField } satisfies Meta<typeof NumberField>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Integer: Story = { args: { labelKey: 'form.field.quantity', name: 'qty', value: 10 } };
export const DerivedReadOnly: Story = {
  args: { labelKey: 'form.number.derived', name: 'cbm', value: 1.2, derived: true },
};

const stepperArgs = {
  labelKey: 'form.field.quantity',
  name: 'length',
  stepper: true,
  min: 8,
  max: 12,
  step: 2,
} as const;
export const StepperMiddle: Story = { args: { ...stepperArgs, value: 10 } };
export const StepperAtMin: Story = { args: { ...stepperArgs, value: 8 } };
export const StepperAtMax: Story = { args: { ...stepperArgs, value: 12 } };
export const StepperWithUnit: Story = {
  args: { ...stepperArgs, value: 10, unitKey: 'unit.symbol.MTR' },
};
export const StepperReadOnly: Story = { args: { ...stepperArgs, value: 10, readOnly: true } };
export const StepperWithError: Story = {
  args: { ...stepperArgs, value: 4, error: 'Enter a number from 8 to 12.' },
};
