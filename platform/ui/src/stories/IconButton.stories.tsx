import type { Meta, StoryObj } from '@storybook/react-vite';
import { IconButton } from '../components/icon-button';
import { IconBell } from '../shell/icons';

const meta = { title: 'IconButton', component: IconButton } satisfies Meta<typeof IconButton>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Named: Story = { args: { labelKey: 'list.columns', icon: <IconBell /> } };
export const Laptop32: Story = {
  args: { labelKey: 'shell.notifications', icon: <IconBell /> },
};
