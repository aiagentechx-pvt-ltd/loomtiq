import type { Meta, StoryObj } from '@storybook/react-vite';
import { FormDialog } from '../components/dialogs';
import { TextField } from '../components/fields';

const meta = { title: 'FormDialog', component: FormDialog } satisfies Meta<typeof FormDialog>;
export default meta;
type Story = StoryObj<typeof meta>;
const onCancel = () => undefined;
const fields = <TextField labelKey="form.field.email" name="email" />;

export const WithConfirm: Story = {
  args: {
    open: true,
    title: 'Invite a supplier user',
    confirmLabel: 'Send invite',
    onConfirm: () => undefined,
    onCancel,
    children: fields,
  },
};
export const ConfirmHeldBack: Story = {
  args: {
    open: true,
    title: 'Invite a supplier user',
    confirmLabel: 'Send invite',
    confirmDisabled: true,
    onConfirm: () => undefined,
    onCancel,
    children: fields,
  },
};
export const Busy: Story = {
  args: {
    open: true,
    title: 'Invite a supplier user',
    confirmLabel: 'Send invite',
    busy: true,
    onConfirm: () => undefined,
    onCancel,
    children: fields,
  },
};
export const CloseOnly: Story = {
  args: { open: true, title: 'Invite sent', onCancel, children: <p>The invite link is ready.</p> },
};
