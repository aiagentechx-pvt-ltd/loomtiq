import type { Meta, StoryObj } from '@storybook/react-vite';
import { TrendChart } from '../components/trend-chart';

const weeks = ['W36', 'W37', 'W38', 'W39', 'W40', 'W41', 'W42', 'W43', 'W44', 'W45', 'W46', 'W47'];

const dockToStock = [
  '42.0',
  '39.8',
  '43.1',
  '38.4',
  '37.9',
  '39.2',
  '35.6',
  '36.4',
  '34.1',
  '35.0',
  '32.8',
  '31.5',
];

const units = ['Unit P01', 'Unit P02', 'Unit P03', 'Unit P04', 'Unit P05', 'Unit P06'];

const unitSeries = (offset: number) =>
  units.map((label, index) => ({
    label,
    values: weeks.map((_, week) => String(10 + ((week * 3 + index * 5 + offset) % 17))),
  }));

const meta = { title: 'TrendChart', component: TrendChart } satisfies Meta<typeof TrendChart>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LineWithTarget: Story = {
  args: {
    name: 'Dock-to-stock, median hours by week',
    kind: 'line',
    categories: weeks,
    series: [{ label: 'Median hours', values: dockToStock }],
    target: { label: 'Target 24 h', value: '24' },
    width: 560,
  },
};

/** No receipt was released in week 40, so there is no time to show for it. */
export const LineWithGap: Story = {
  args: {
    ...LineWithTarget.args,
    series: [
      {
        label: 'Median hours',
        values: dockToStock.map((hours, week) => (weeks[week] === 'W40' ? null : hours)),
      },
    ],
  },
};

export const LastValueLabelled: Story = {
  args: { ...LineWithTarget.args, lastValue: 'labelled' },
};

export const Columns: Story = {
  args: {
    name: 'GRNs confirmed by week',
    kind: 'columns',
    categories: weeks.slice(0, 6),
    series: unitSeries(0)
      .slice(0, 2)
      .map((member) => ({ ...member, values: member.values.slice(0, 6) })),
    width: 560,
  },
};

export const SixLines: Story = {
  args: {
    name: 'Receipts by unit',
    kind: 'line',
    categories: weeks,
    series: unitSeries(0),
    width: 560,
  },
};

export const OtherAfterSix: Story = {
  args: {
    name: 'Receipts by unit, small units added together',
    kind: 'columns',
    categories: weeks.slice(0, 4),
    series: [...unitSeries(0), { label: 'Unit P07', values: ['4', '5', '6', '7'] }].map(
      (member) => ({
        ...member,
        values: member.values.slice(0, 4),
      }),
    ),
    width: 560,
  },
};

export const LineDark: Story = {
  args: LineWithTarget.args,
  parameters: { uiKit: { colorScheme: 'dark' } },
};

export const ColumnsDark: Story = {
  args: Columns.args,
  parameters: { uiKit: { colorScheme: 'dark' } },
};
