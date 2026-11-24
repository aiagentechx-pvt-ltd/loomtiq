import type { Meta, StoryObj } from '@storybook/react-vite';
import { SessionTimeoutDialog } from '../shell/session-timeout-dialog';

const meta = {
  title: 'SessionTimeoutDialog',
  component: SessionTimeoutDialog,
  args: { open: true, secondsLeft: 45, onStay: () => undefined, onSignOut: () => undefined },
} satisfies Meta<typeof SessionTimeoutDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OneMinuteLeft: Story = {};
export const LastTenSeconds: Story = { args: { secondsLeft: 8 } };
export const Staying: Story = { args: { busy: true } };
export const StayFailed: Story = { args: { failed: true } };
