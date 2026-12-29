import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryInspectionApi } from './memory-inspection-api';
import { characteristicLimitsSample, inspectionSetupSample } from './inspection-sample';
import { StandardsScreen } from './standards-screen';

const meta = {
  title: 'Quality/Standards',
  component: StandardsScreen,
  args: {
    api: new MemoryInspectionApi(),
    limitsChangePath: '/quality/point-limits',
  },
} satisfies Meta<typeof StandardsScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two standards, each with its version, tests and scoring method. */
export const Ready: Story = {};

/** A standard whose method has a limits page, with the tenant's limits in force. */
export const LimitsInForce: Story = {
  args: { api: new MemoryInspectionApi(characteristicLimitsSample) },
};

/** No standard is set up. */
export const Empty: Story = {
  args: {
    api: new MemoryInspectionApi({
      setup: { ...inspectionSetupSample, standards: [] },
      scoreUnit: () => ({ verdict: 'pass', grade: null, measures: [] }),
      scoreLot: () => ({ verdict: 'pass', grade: null, measures: [] }),
    }),
  },
};
