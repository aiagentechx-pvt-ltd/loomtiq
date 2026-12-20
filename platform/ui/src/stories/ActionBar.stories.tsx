import type { Meta, StoryObj } from '@storybook/react-vite';
import { ActionBar } from '../components/action-bar';
import { Button, Select } from '../components/controls';
import { DisabledReason } from '../components/disabled-reason';

const meta = {
  title: 'ActionBar',
  component: ActionBar,
} satisfies Meta<typeof ActionBar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Split: Story = {
  args: {
    start: (
      <DisabledReason danger reason="Rejecting a vehicle cannot be recorded yet.">
        {'Reject vehicle'}
      </DisabledReason>
    ),
    children: (
      <>
        <Select
          aria-label={'Assign dock'}
          width="compact"
          options={[
            { value: 'a', label: 'Dock A' },
            { value: 'b', label: 'Dock B' },
          ]}
        />
        <Button primary>{'Gate in'}</Button>
      </>
    ),
  },
};
