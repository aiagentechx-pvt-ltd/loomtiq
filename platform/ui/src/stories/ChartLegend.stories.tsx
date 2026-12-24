import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChartLegend } from '../components/chart-legend';

const stockStates = [
  { label: 'Available', value: '62%', swatch: { tone: 'teal' as const } },
  { label: 'Allocated', value: '24%', swatch: { tone: 'indigo' as const } },
  { label: 'QC pending', value: '5.4%', swatch: { tone: 'neutral' as const } },
  { label: 'QC hold', value: '4.8%', swatch: { tone: 'amber' as const } },
  { label: 'Quarantine', value: '2.6%', swatch: { tone: 'violet' as const } },
  { label: 'Rejected', value: '1.2%', swatch: { tone: 'rose' as const } },
];

const lines = ['Unit P01', 'Unit P02', 'Unit P03', 'Unit P04', 'Unit P05', 'Other'].map(
  (label, series) => ({ label, swatch: { series } }),
);

const meta = { title: 'ChartLegend', component: ChartLegend } satisfies Meta<typeof ChartLegend>;
export default meta;
type Story = StoryObj<typeof meta>;

export const WithValues: Story = { args: { items: stockStates } };

export const SeriesMarkers: Story = { args: { items: lines } };

export const Dark: Story = {
  args: { items: stockStates },
  parameters: { uiKit: { colorScheme: 'dark' } },
};

export const SeriesMarkersDark: Story = {
  args: { items: lines },
  parameters: { uiKit: { colorScheme: 'dark' } },
};

/** Below a large meter: its solid colours, and a word opens the records behind it. */
export const SolidAndOpening: Story = {
  args: {
    items: stockStates.map((state) => ({
      ...state,
      swatch: { ...state.swatch, fill: 'solid' as const },
      onOpen: () => undefined,
    })),
  },
};
