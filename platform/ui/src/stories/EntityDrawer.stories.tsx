import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityDrawer } from '../components/patterns';
import { TextField } from '../components/fields';

const meta = { title: 'EntityDrawer', component: EntityDrawer } satisfies Meta<typeof EntityDrawer>;
export default meta;
type Story = StoryObj<typeof meta>;
const close = () => undefined;
export const Create: Story = {
  args: { open: true, mode: 'create', onClose: close },
  render: (args) => (
    <EntityDrawer {...args}>
      <TextField labelKey="form.field.code" name="code" />
    </EntityDrawer>
  ),
};
export const Edit: Story = { args: { open: true, mode: 'edit', onClose: close } };
export const FooterActions: Story = {
  args: { open: true, mode: 'edit', width: 640, onClose: close },
};
