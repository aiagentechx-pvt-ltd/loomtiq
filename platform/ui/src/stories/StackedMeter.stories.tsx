import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlanTableCard } from '../form/entry';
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

const stockByState = [
  { tone: 'teal', label: 'Available', percent: 62, value: '62%' },
  { tone: 'indigo', label: 'Allocated', percent: 24, value: '24%' },
  { tone: 'neutral', label: 'QC pending', percent: 5.4, value: '5.4%' },
  { tone: 'amber', label: 'QC hold', percent: 4.8, value: '4.8%' },
  { tone: 'violet', label: 'Quarantine', percent: 2.6, value: '2.6%' },
  { tone: 'rose', label: 'Rejected', percent: 1.2, value: '1.2%' },
] as const;

/** A dashboard card's bar. Each word in the legend opens the records behind it. */
export const Large: Story = {
  args: {
    size: 'large',
    legend: true,
    segments: stockByState.map((segment) => ({ ...segment, onOpen: () => undefined })),
  },
};

export const LargeDark: Story = {
  args: Large.args,
  parameters: { uiKit: { colorScheme: 'dark' } },
};

const allocationColumns = [
  'Pick',
  'Needed by',
  'Request · for',
  'Item',
  'Need',
  'Coverage',
  'Allocation policy',
  'Status',
];

/** A plan table with the meter in a content-sized cell; open at 1440 and at 768 to see the floor hold. */
export const InATableCell: Story = {
  args: {
    size: 'cell',
    segments: [
      { tone: 'indigo', label: 'Allocated', percent: 40 },
      { tone: 'teal', label: 'Available', percent: 35 },
      { tone: 'neutral', label: 'Gap', percent: 10 },
    ],
  },
  parameters: { layout: 'padded' },
  render: (args) => (
    <PlanTableCard label="Allocation board" cells="single-line">
      <table className="lq-plan-table">
        <thead>
          <tr>
            {allocationColumns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{'Pick 0001'}</td>
            <td>{'4 Dec 2026, 09:00'}</td>
            <td>{'Northern Mills Trading Company'}</td>
            <td>{'Cotton poplin, white, 150 cm'}</td>
            <td>{'1,200.000 m'}</td>
            <td>
              <StackedMeter {...args} />
            </td>
            <td>{'Reserve oldest stock first'}</td>
            <td>{'Partly covered'}</td>
          </tr>
        </tbody>
      </table>
    </PlanTableCard>
  ),
  globals: { viewport: { value: 'tablet', isRotated: false } },
};
