import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PlanApi, PlanUsage } from './plan-api';
import { PlanUsageScreen } from './plan-usage-screen';

const growth: PlanUsage = {
  product: 'loomtiq',
  planCode: 'LQ-GROWTH',
  state: 'active',
  validFrom: '2026-04-01',
  validTo: '2027-03-31',
  isDefault: false,
  features: ['core', 'food-ops'],
  resources: [
    { kind: 'named-user', limit: 50, inUse: 38 },
    { kind: 'site', limit: 10, inUse: 10 },
  ],
};

function plan(usage: PlanUsage): PlanApi {
  return {
    async readPlan() {
      return { ok: true, data: usage };
    },
  };
}

const meta = {
  title: 'Administration/Plan and usage',
  component: PlanUsageScreen,
} satisfies Meta<typeof PlanUsageScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An active plan with one limit reached. */
export const PlanAndUsage: Story = {
  args: { api: plan(growth) },
};

/** No plan applied yet: every module, no limits. */
export const DefaultPlan: Story = {
  args: {
    api: plan({
      ...growth,
      planCode: 'default',
      isDefault: true,
      validFrom: null,
      validTo: null,
      features: [],
      resources: [
        { kind: 'named-user', limit: null, inUse: 38 },
        { kind: 'site', limit: null, inUse: 6 },
      ],
    }),
  },
};
