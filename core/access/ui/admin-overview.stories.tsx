import type { Meta, StoryObj } from '@storybook/react-vite';
import { applications, type PolicyView } from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import { AdminOverview } from './admin-overview';
import { MemoryAdminApi } from './memory-admin-api';
import type { PlanApi } from './plan-api';
import type { PolicyApi } from './policy-api';

const everything: readonly ActionGrant[] = ['users', 'roles', 'policy', 'plan'].map((menu) => ({
  module: 'access',
  menu,
  actions: ['view', 'save', 'edit'],
}));

const plan: PlanApi = {
  async readPlan() {
    return {
      ok: true,
      data: {
        product: 'loomtiq',
        planCode: 'LQ-GROWTH',
        state: 'active',
        validFrom: '2026-04-01',
        validTo: '2027-03-31',
        isDefault: false,
        features: ['core', 'food-ops'],
        resources: [
          { kind: 'named-user', limit: 50, inUse: 38 },
          { kind: 'site', limit: 10, inUse: 6 },
        ],
      },
    };
  },
};

const view: PolicyView = {
  application: null,
  version: 1,
  values: {
    idleMinutes: { value: 5, source: 'default' },
    'password.minLength': { value: 8, source: 'customer' },
    'throttle.attempts': { value: 5, source: 'default' },
    'mfa.requiredForPrivileged': { value: false, source: 'default' },
  },
};

const policy: PolicyApi = {
  async readPolicy() {
    return { ok: true, data: view };
  },
  async savePolicy() {
    return { ok: true, data: view };
  },
  async listApplications() {
    return { ok: true, data: applications.map((item) => ({ ...item })) };
  },
};

const failingPolicy: PolicyApi = {
  ...policy,
  async readPolicy() {
    return { ok: false, failure: { code: 'NET-001', message: 'Offline.' } };
  },
};

const meta = {
  title: 'Administration/Overview',
  component: AdminOverview,
} satisfies Meta<typeof AdminOverview>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {
  args: { admin: new MemoryAdminApi(), plan, policy, grants: everything, onOpen: () => {} },
};

/** One read failed: its block says so and the rest still show. */
export const OneBlockDidNotLoad: Story = {
  args: {
    admin: new MemoryAdminApi(),
    plan,
    policy: failingPolicy,
    grants: everything,
    onOpen: () => {},
  },
};
