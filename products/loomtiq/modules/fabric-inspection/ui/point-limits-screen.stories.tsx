import type { Meta, StoryObj } from '@storybook/react-vite';
import { PointLimitsScreen } from './point-limits-screen';
import {
  sampleOwnLimits,
  samplePackLimits,
  samplePlannedLimits,
  SamplePointLimitsApi,
} from './point-limits.sample';

const meta = {
  title: 'Inspection/Point limits',
  component: PointLimitsScreen,
  parameters: { layout: 'fullscreen' },
  args: { api: new SamplePointLimitsApi(), canEdit: true },
} satisfies Meta<typeof PointLimitsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const StandardValues: Story = {};

export const OwnLimits: Story = {
  args: { api: new SamplePointLimitsApi({ ...samplePackLimits, current: sampleOwnLimits }) },
};

export const PlannedChange: Story = {
  args: {
    api: new SamplePointLimitsApi({
      ...samplePackLimits,
      current: sampleOwnLimits,
      planned: samplePlannedLimits,
    }),
  },
};

export const ViewOnly: Story = {
  args: {
    api: new SamplePointLimitsApi({ ...samplePackLimits, current: sampleOwnLimits }),
    canEdit: false,
  },
};
