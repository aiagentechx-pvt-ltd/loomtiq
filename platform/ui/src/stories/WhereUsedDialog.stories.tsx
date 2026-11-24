import type { Meta, StoryObj } from '@storybook/react-vite';
import { WhereUsedDialog } from '../components/dialogs';

const meta = { title: 'WhereUsedDialog', component: WhereUsedDialog } satisfies Meta<
  typeof WhereUsedDialog
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const InUse: Story = {
  args: { open: true, rows: [{ key: '1', label: 'PO-88421' }], onClose: () => undefined },
};
export const NotInUse: Story = { args: { open: true, rows: [], onClose: () => undefined } };
