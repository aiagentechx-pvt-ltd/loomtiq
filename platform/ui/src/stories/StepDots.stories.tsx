import type { Meta, StoryObj } from '@storybook/react-vite';
import { StepDots } from '../components/step-dots';

const meta = {
  title: 'StepDots',
  component: StepDots,
  args: { current: 2, total: 3 },
} satisfies Meta<typeof StepDots>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SecondOfThree: Story = {};

export const ThirdOfThree: Story = {
  args: { current: 3, total: 3 },
};

export const FirstOfThree: Story = {
  args: { current: 1, total: 3 },
};
