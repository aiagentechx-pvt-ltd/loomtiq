import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { applications, type PolicyView } from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import type { PolicyApi } from './policy-api';
import { PolicyScreen } from './policy-screen';

const editor: readonly ActionGrant[] = [
  { module: 'access', menu: 'policy', actions: ['view', 'edit'] },
];

type Entry = PolicyView['values'][string];

function entry(value: number | boolean, source: Entry['source'] = 'default'): Entry {
  return { value, source };
}

const customerLevel: PolicyView = {
  application: null,
  version: 3,
  values: {
    idleMinutes: entry(5),
    absoluteHours: entry(12),
    warnSeconds: entry(60),
    singleSessionPerChannel: entry(true),
    keepSignedInAllowed: entry(true),
    rememberEmployeeAllowed: entry(true),
    'password.minLength': entry(8, 'customer'),
    'password.upper': entry(true, 'customer'),
    'password.lower': entry(true, 'customer'),
    'password.digit': entry(true, 'customer'),
    'password.special': entry(false),
    'password.historyCount': entry(3, 'customer'),
    'password.temporaryHours': entry(24),
    'throttle.attempts': entry(5),
    'throttle.windowMinutes': entry(15),
    'mfa.requiredForPrivileged': entry(false),
    'pin.length': entry(4),
    'floor.recentShown': entry(true),
    'floor.recentCount': entry(3),
    'floor.codePinAllowed': entry(true),
    'badge.lifetimeDays': entry(365, 'customer'),
  },
};

/** Reads one sample policy. Saves echo it back, so a story never changes. */
const sample: PolicyApi = {
  async readPolicy() {
    return { ok: true, data: customerLevel };
  },
  async savePolicy() {
    return { ok: true, data: customerLevel };
  },
  async listApplications() {
    return { ok: true, data: applications.map((item) => ({ ...item })) };
  },
};

const meta = {
  title: 'Administration/Security settings',
  component: PolicyScreen,
} satisfies Meta<typeof PolicyScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** With no change yet. */
export const SecuritySettings: Story = {
  args: { api: sample, grants: editor },
};

/** The minimum length raised, not saved yet. */
export const OneChange: Story = {
  args: { api: sample, grants: editor },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByRole('spinbutton', { name: /Minimum length/ });
    await userEvent.clear(field);
    await userEvent.type(field, '10');
  },
};
