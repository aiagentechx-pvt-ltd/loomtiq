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

/** The person may change the numbers of the first standard. */
export const EditSampling: Story = {
  args: { ...Sampling.args, canEditSamplingNumbers: true },
};

/** A change of the numbers starts later. */
export const PlannedSampling: Story = {
  args: {
    ...Sampling.args,
    canEditSamplingNumbers: true,
    samplingNumbers: new MemorySamplingNumbersApi({
      ...samplingNumbersSample,
      planned: {
        numbers: { percentage: '20', minimum: 5 },
        validFrom: '2027-01-04',
        validTo: null,
        version: 3,
      },
    }),
  },
};
