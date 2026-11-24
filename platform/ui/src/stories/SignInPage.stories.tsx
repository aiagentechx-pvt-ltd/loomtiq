import type { Meta, StoryObj } from '@storybook/react-vite';
import { SignInPage } from '../shell/sign-in-page';

const meta = {
  title: 'SignInPage',
  component: SignInPage,
  args: {
    signInHref: '/api/auth/login',
    notices: [
      { when: 'Today, 06:00', what: 'The weighbridge integration is down for maintenance.' },
      { when: 'Yesterday', what: 'Fabric grading reports now show the packing date.' },
    ],
    environment: 'Production',
    businessDate: '20 Nov 2026',
    version: '1.4.2',
    companyName: 'Northwind Foods',
    supportEmail: 'support@northwind.example',
    supportContact: 'extension 4100',
    onNotYou: () => undefined,
  },
} satisfies Meta<typeof SignInPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const form = { variant: 'form' } as const;
const employee = { name: 'Meera Nair', code: '40213' };

export const FormDefault: Story = { args: { ...form, state: 'default' } };
export const FormReturning: Story = { args: { ...form, state: 'returning', employee } };
export const FormWrongPassword: Story = { args: { ...form, state: 'wrong', employee } };
export const FormInactive: Story = { args: { ...form, state: 'inactive' } };
export const FormTimedOut: Story = { args: { ...form, state: 'timed-out', employee } };
export const FormElsewhere: Story = { args: { ...form, state: 'elsewhere', employee } };
export const FormSigningIn: Story = { args: { ...form, state: 'signing-in', employee } };

export const RedirectDefault: Story = { args: { variant: 'redirect' } };
export const RedirectSignedOut: Story = {
  args: { variant: 'redirect', notice: { kind: 'signed-out' } },
};
export const RedirectFailed: Story = {
  args: { variant: 'redirect', notice: { kind: 'failed', code: 'AUTH-014' } },
};

const unlock = { variant: 'form', unlock: { idleMinutes: 5 }, employee } as const;
export const UnlockLocked: Story = { args: { ...unlock, state: 'returning' } };
export const UnlockWrongPassword: Story = { args: { ...unlock, state: 'wrong' } };
export const UnlockSigningIn: Story = { args: { ...unlock, state: 'signing-in' } };
export const UnlockBusy: Story = {
  args: { ...unlock, state: 'returning', notice: { kind: 'busy' } },
};
export const UnlockAfterReload: Story = {
  args: { variant: 'form', unlock: { idleMinutes: 5 }, state: 'returning' },
};
