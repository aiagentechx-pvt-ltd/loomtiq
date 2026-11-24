import type { Meta, StoryObj } from '@storybook/react-vite';
import { UserMenu } from '../shell/shell';

const meta = { title: 'UserMenu', component: UserMenu } satisfies Meta<typeof UserMenu>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SignedIn: Story = { args: { name: 'Demo Manager', role: 'Planner' } };
export const Shortcuts: Story = { args: { name: 'Demo Manager', role: 'Planner' } };
export const SignOut: Story = { args: { name: 'Demo Manager', role: 'Planner' } };
