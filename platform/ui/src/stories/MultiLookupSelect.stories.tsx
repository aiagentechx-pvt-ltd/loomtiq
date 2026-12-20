import type { Meta, StoryObj } from '@storybook/react-vite';
import { MultiLookupSelect } from '../components/multi-lookup-select';

const meta = {
  title: 'MultiLookupSelect',
  component: MultiLookupSelect,
} satisfies Meta<typeof MultiLookupSelect>;
export default meta;
type Story = StoryObj<typeof meta>;

const options = [
  { value: 'alpha', label: 'Branch Alpha' },
  { value: 'beta', label: 'Branch Beta' },
  { value: 'gamma', label: 'Branch Gamma' },
];
const noop = () => undefined;
const base = {
  labelKey: 'form.field.customer',
  name: 'customers',
  options,
  placeholder: 'Add an option',
  hint: 'Choose at least one',
  onChange: noop,
} as const;

export const Empty: Story = { args: { ...base, values: [] } };
export const TwoChosen: Story = { args: { ...base, values: ['alpha', 'beta'] } };
export const WithError: Story = {
  args: { ...base, values: [], required: true, error: 'Pick at least one option to continue' },
};
export const Disabled: Story = { args: { ...base, values: ['alpha', 'beta'], disabled: true } };
export const Loading: Story = { args: { ...base, values: [], options: [], loading: true } };
