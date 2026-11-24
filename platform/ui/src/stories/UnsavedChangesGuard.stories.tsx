import type { Meta, StoryObj } from '@storybook/react-vite';
import { UnsavedChangesGuard } from '../components/dialogs';

const meta = { title: 'UnsavedChangesGuard', component: UnsavedChangesGuard } satisfies Meta<
  typeof UnsavedChangesGuard
>;
export default meta;
type Story = StoryObj<typeof meta>;
const handlers = { onStay: () => undefined, onDiscard: () => undefined, onSave: () => undefined };
export const Stay: Story = { args: { open: true, record: 'ITM-10428', ...handlers } };
export const Discard: Story = { args: { open: true, record: 'ITM-10428', ...handlers } };
export const Save: Story = { args: { open: true, record: 'ITM-10428', ...handlers } };
