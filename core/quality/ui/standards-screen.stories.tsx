import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryInspectionApi } from './memory-inspection-api';
import { characteristicLimitsSample } from './inspection-sample';
import { memoryStandardLimitsReads } from './standard-limits-reads';
import { standardLimitsSample, standardsSample } from './standards-sample';
import { StandardsScreen } from './standards-screen';

const apiWith = (setup: typeof standardsSample) =>
  new MemoryInspectionApi({ ...characteristicLimitsSample, setup });

const meta = {
  title: 'Quality/Standards',
  component: StandardsScreen,
  args: {
    api: apiWith(standardsSample),
    limitsReads: memoryStandardLimitsReads([standardLimitsSample]),
    onChangeLimits: () => undefined,
  },
} satisfies Meta<typeof StandardsScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two standards. The first is open, with the limits the tenant set. */
export const Ready: Story = {};

/** The person may not see the limits. */
export const WithoutLimits: Story = {
  args: { limitsReads: undefined, onChangeLimits: undefined },
};

/** No standard is set up. */
export const Empty: Story = {
  args: { api: apiWith({ ...standardsSample, standards: [] }) },
};
