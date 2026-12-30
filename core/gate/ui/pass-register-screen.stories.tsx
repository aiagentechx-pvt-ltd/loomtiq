import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { memoryPassRegister } from './memory-pass-register';
import type { PassRegisterFilter } from './pass-register-filter';
import { PassRegisterScreen, type PassRegisterScreenProps } from './pass-register-screen';

function RegisterWithFilter(props: PassRegisterScreenProps) {
  const [filter, setFilter] = useState<PassRegisterFilter>(props.filter);
  return <PassRegisterScreen {...props} filter={filter} onFilterChange={setFilter} />;
}

const openNothing = () => undefined;

const meta = {
  title: 'Purchasing/Gate passes',
  component: PassRegisterScreen,
  render: RegisterWithFilter,
  args: {
    api: { passRegister: memoryPassRegister() },
    filter: { tab: 'all', search: '' },
    onFilterChange: openNothing,
    documentActionsOf: () => ({ onOpenDocument: openNothing, onPrint: openNothing }),
    postings: { kind: 'ready', backlog: { failed: 0, pending: 0 } },
  },
} satisfies Meta<typeof PassRegisterScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Passes of both directions, one in each state. */
export const Passes: Story = {};

/** No pass issued yet. */
export const Empty: Story = { args: { api: { passRegister: memoryPassRegister([]) } } };

/** The register could not be read. */
export const ReadFailed: Story = {
  args: { api: { passRegister: () => Promise.reject(new Error('offline')) } },
};
