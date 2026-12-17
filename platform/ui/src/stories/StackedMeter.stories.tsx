import type { Meta, StoryObj } from '@storybook/react-vite';
import { StackedMeter } from '../components/stacked-meter';
import type { SwatchTone } from '../components/chart-legend';

const everyTone: readonly { tone: SwatchTone; label: string; percent: number }[] = [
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

export const NeutralTone: Story = {
  args: {
    segments: [
      { tone: 'teal', label: 'Available', percent: 50 },
      { tone: 'neutral', label: 'In QC', percent: 20 },
      { tone: 'neutral', label: 'Gap', percent: 10 },
    ],
  },
};

export const WithLegend: Story = {
  args: {
    legend: true,
    segments: [
      { tone: 'indigo', label: 'Allocated', percent: 40, value: '40%' },
      { tone: 'teal', label: 'Available', percent: 35, value: '35%' },
      { tone: 'neutral', label: 'In QC', percent: 15, value: '15%' },
    ],
  },
};

export const WithLegendDark: Story = {
  args: WithLegend.args,
  parameters: { uiKit: { colorScheme: 'dark' } },
};
