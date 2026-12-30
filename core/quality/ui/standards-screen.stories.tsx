import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryInspectionApi } from './memory-inspection-api';
import { characteristicLimitsSample } from './inspection-sample';
import { MemorySamplingNumbersApi } from './memory-sampling-numbers-api';
import { memoryStandardLimitsReads } from './standard-limits-reads';
import {
  sampledStandardsSample,
  samplingNumbersSample,
  standardLimitsSample,
  standardsSample,
} from './standards-sample';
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

/** Three sampling rules. The first is open: the tenant set its percentage. */
export const Sampling: Story = {
  args: {
    api: apiWith(sampledStandardsSample),
    samplingNumbers: new MemorySamplingNumbersApi(samplingNumbersSample),
  },
};
