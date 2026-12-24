import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlanTableCard } from '../form/entry';

const columns = [
  'Arrived',
  'Supplier',
  'Vehicle',
  'Document',
  'Purchase order',
  'Expected',
  'Stage',
  'Inspection',
];
const NUMBER_COLUMN = 'Packages';

function SampleTable() {
  return (
    <table className="lq-plan-table">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
          <th scope="col" className="lq-qty">
            {NUMBER_COLUMN}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>{'2 Dec 2026, 13:10'}</td>
          <td>{'Northern Mills Trading Company'}</td>
          <td>{'VEH-0001'}</td>
          <td>{'DC-2026-000481'}</td>
          <td>{'PO-0001, PO-0101'}</td>
          <td>{'4 Dec 2026, 09:00'}</td>
          <td>{'Unloading'}</td>
          <td>{'Not set up yet'}</td>
          <td className="lq-qty">{'12'}</td>
        </tr>
      </tbody>
    </table>
  );
}

const meta = {
  title: 'PlanTableCard',
  component: PlanTableCard,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof PlanTableCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WrapCells: Story = {
  args: { label: 'Inbound', cells: 'wrap' },
  render: (args) => (
    <PlanTableCard {...args}>
      <SampleTable />
    </PlanTableCard>
  ),
  globals: { viewport: { value: 'tablet', isRotated: false } },
};

export const SingleLineCells: Story = {
  args: { label: 'Inbound', cells: 'single-line' },
  render: (args) => (
    <PlanTableCard {...args}>
      <SampleTable />
    </PlanTableCard>
  ),
  globals: { viewport: { value: 'tablet', isRotated: false } },
};

/** A short table inside a dashboard card. */
export const CompactRows: Story = {
  args: { label: 'Needs a decision', rows: 'compact' },
  render: (args) => (
    <PlanTableCard {...args}>
      <SampleTable />
    </PlanTableCard>
  ),
};
