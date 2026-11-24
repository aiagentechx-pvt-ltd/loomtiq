import type { Meta, StoryObj } from '@storybook/react-vite';
import { SideNav } from '../shell/shell';

const meta = { title: 'SideNav', component: SideNav } satisfies Meta<typeof SideNav>;
export default meta;
type Story = StoryObj<typeof meta>;
export const GroupExpanded: Story = { args: { selectedKey: 'items', collapsed: false } };
export const GroupHiddenByFlag: Story = {
  args: { selectedKey: 'items', flags: { finance: false, workforce: false } },
};
export const CollapsedRail: Story = { args: { selectedKey: 'items', collapsed: true } };
