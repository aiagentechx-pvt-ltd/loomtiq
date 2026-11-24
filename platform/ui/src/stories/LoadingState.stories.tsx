import type { Meta, StoryObj } from '@storybook/react-vite';
import { LoadingState } from '../components/states';

const meta = { title: 'LoadingState', component: LoadingState } satisfies Meta<typeof LoadingState>;
export default meta;
type Story = StoryObj<typeof meta>;
export const GridSkeleton: Story = { args: { variant: 'table' } };
export const Block: Story = {};
