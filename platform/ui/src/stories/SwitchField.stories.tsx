import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { SwitchField, type SwitchFieldProps } from '../components/fields';

function Controlled(props: SwitchFieldProps) {
  const [checked, setChecked] = useState(props.checked);
  return <SwitchField {...props} checked={checked} onChange={setChecked} />;
}

const meta = {
  title: 'SwitchField',
  component: SwitchField,
  render: (args) => <Controlled {...args} />,
  args: { labelKey: 'form.field.title', checked: true, hint: 'Applies at the next sign-in.' },
} satisfies Meta<typeof SwitchField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const On: Story = {};
export const Off: Story = { args: { checked: false } };
export const Disabled: Story = { args: { disabled: true } };
export const ReadOnly: Story = { args: { readOnly: true } };
export const WithError: Story = { args: { error: 'Turn this on to continue.', checked: false } };
