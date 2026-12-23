import type { Meta, StoryObj } from '@storybook/react-vite';
import { HeldCommandNotice } from '../commands/held-command-notice';

const sentAt = '2026-12-14T09:30:00.000Z';

const meta = {
  title: 'HeldCommandNotice',
  component: HeldCommandNotice,
  args: {
    offer: { kind: 'sendAgain', sentAt },
    isBusy: false,
    onSendAgain: () => {},
    onDrop: () => {},
  },
} satisfies Meta<typeof HeldCommandNotice>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SendAgain: Story = { args: { subject: 'TRK-4471' } };
export const WithNote: Story = {
  args: {
    subject: 'TRK-4471',
    note: 'If it was not saved the first time, the time recorded will be the time you send it again.',
  },
};
export const CannotSend: Story = {
  args: { subject: 'TRK-4471', offer: { kind: 'cannotSend', sentAt } },
};
