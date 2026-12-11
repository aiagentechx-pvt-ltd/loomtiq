import type { Meta, StoryObj } from '@storybook/react-vite';
import { StackedMeter } from '../components/stacked-meter';
import type { ToneName } from '../theme/palette';

const everyTone: readonly { tone: ToneName; label: string; percent: number }[] = [
  { tone: 'cyan', label: 'Cyan', percent: 12.5 },
  { tone: 'orange', label: 'Orange', percent: 12.5 },
  { tone: 'violet', label: 'Violet', percent: 12.5 },
  { tone: 'amber', label: 'Amber', percent: 12.5 },
  { tone: 'teal', label: 'Teal', percent: 12.5 },
  { tone: 'blue', label: 'Blue', percent: 12.5 },
  { tone: 'rose', label: 'Rose', percent: 12.5 },
  { tone: 'indigo', label: 'Indigo', percent: 12.5 },
];

const meta = {
  title: 'StackedMeter',
  component: StackedMeter,
} satisfies Meta<typeof StackedMeter>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Coverage: Story = {
  args: {
    segments: [
      { tone: 'indigo', label: 'Allocated', percent: 40 },
      { tone: 'teal', label: 'Available', percent: 35 },
      { tone: 'amber', label: 'Waiting', percent: 15 },
    ],
  },
};

export const EveryTone: Story = {
  args: { segments: [...everyTone] },
};
