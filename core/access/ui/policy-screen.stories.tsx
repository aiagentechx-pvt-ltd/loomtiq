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
    'floor.signInsPerAddress': entry(30),
    'badge.lifetimeDays': entry(365, 'customer'),
  },
};

/** Reads one sample policy at any level. Saves echo it back, so a story never changes. */
function sampleApi(overrides: Partial<PolicyApi> = {}): PolicyApi {
  return {
    async readPolicy(application) {
      return { ok: true, data: { ...customerLevel, application } };
    },
    async savePolicy() {
      return { ok: true, data: customerLevel };
    },
    async listApplications() {
      return { ok: true, data: applications.map((item) => ({ ...item })) };
    },
    ...overrides,
  };
}

const meta = {
  title: 'Administration/Security settings',
  component: PolicyScreen,
} satisfies Meta<typeof PolicyScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The customer level with no change yet. */
export const SecuritySettings: Story = {
  args: { api: sampleApi(), grants: editor },
};

/** The Field app level: only the values the field app reads. */
export const FieldApp: Story = {
  args: { api: sampleApi(), grants: editor },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('tab', { name: 'Field app' }));
  },
};

/** The Web app level reads nothing of its own yet, so it shows a note and no save bar. */
export const WebAppNote: Story = {
  args: { api: sampleApi(), grants: editor },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('tab', { name: 'Web app' }));
  },
};

/** The minimum length raised, not saved yet. */
export const OneChange: Story = {
  args: { api: sampleApi(), grants: editor },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByRole('spinbutton', { name: /Minimum length/ });
    await userEvent.clear(field);
    await userEvent.type(field, '10');
  },
};

/** Someone else saved first: their values are loaded and this person's change stays marked. */
export const Conflict: Story = {
  args: {
    api: sampleApi({
      async savePolicy() {
        return {
          ok: false,
          failure: {
            code: 'WRITE-003',
            message: 'Someone saved first',
            conflict: {
              version: 4,
              changedBy: { type: 'user', displayName: 'Ravi Kumar' },
              changedAt: '2026-11-22T05:00:00.000Z',
              server: null,
            },
          },
        };
      },
    }),
    grants: editor,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByRole('spinbutton', { name: /Minimum length/ });
    await userEvent.clear(field);
    await userEvent.type(field, '10');
    await userEvent.click(canvas.getByRole('button', { name: 'Save settings' }));
  },
};

/** The settings could not be read. */
export const LoadError: Story = {
  args: {
    api: sampleApi({
      async readPolicy() {
        return { ok: false, failure: { code: 'AUTH-005', message: 'No access' } };
      },
    }),
    grants: editor,
  },
};
