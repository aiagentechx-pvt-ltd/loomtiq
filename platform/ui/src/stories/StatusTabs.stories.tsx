import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatusTabs } from '../components/list';

const meta = { title: 'StatusTabs', component: StatusTabs } satisfies Meta<typeof StatusTabs>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Active: Story = { args: { active: 'active', activeCount: 120, inactiveCount: 8 } };
export const Inactive: Story = { args: { active: 'inactive', activeCount: 120, inactiveCount: 8 } };
export const Counts: Story = { args: { active: 'active', activeCount: 120, inactiveCount: 8 } };
