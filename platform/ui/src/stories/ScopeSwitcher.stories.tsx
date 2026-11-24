import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScopeSwitcher } from '../shell/shell';

const meta = { title: 'ScopeSwitcher', component: ScopeSwitcher } satisfies Meta<
  typeof ScopeSwitcher
>;
export default meta;
type Story = StoryObj<typeof meta>;
const branches = [
  { id: 'k1', label: 'Main Branch' },
  { id: 'k2', label: 'North Plant' },
];
const base = {
  organisation: 'Northwind Foods',
  company: 'Metals',
  branch: 'Main Branch',
  branches,
  activeBranchId: 'k1',
  timeZone: 'Asia/Kolkata',
};
export const Corporate: Story = {
  args: { ...base, corporate: true, wide: true },
};
export const OneBranch: Story = {
  args: {
    ...base,
    branches: [{ id: 'k1', label: 'Main Branch' }],
  },
};
export const DirtyFormBlocked: Story = { args: { ...base, dirty: true, corporate: true } };
