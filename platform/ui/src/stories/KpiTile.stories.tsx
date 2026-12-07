import type { Meta, StoryObj } from '@storybook/react-vite';
import { KpiTile, KpiTiles } from '../components/kpi-tile';

const meta = { title: 'KpiTile', component: KpiTile } satisfies Meta<typeof KpiTile>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Plain: Story = { args: { label: 'Open tasks', value: '21', detail: '6 urgent' } };
export const Toned: Story = { args: { label: 'Available', value: '1,250 MTR', tone: 'teal' } };
export const Link: Story = { args: { label: 'Open tasks', value: '21', href: '#tasks' } };
export const Meter: Story = {
  args: {
    label: 'Rolls loaded',
    value: '40 / 120',
    detail: '33% · 80 to go',
    meter: { percent: 33, measure: 'done' },
  },
};
export const Grid: Story = {
  args: { label: 'Open tasks', value: '21' },
  render: () => (
    <KpiTiles>
      <KpiTile label="Open tasks" value="21" detail="6 urgent" onOpen={() => undefined} />
      <KpiTile label="Available" value="1,250 MTR" detail="40 PCS" tone="teal" />
      <KpiTile label="On hold" value="8 MTR" tone="orange" />
    </KpiTiles>
  ),
};
