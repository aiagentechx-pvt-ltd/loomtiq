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
    label: 'Packages loaded',
    value: '40',
    suffix: '/ 120',
    detail: '33% · 80 to go',
    meter: { percent: 33, measure: 'done' },
  },
};
export const DeltaUp: Story = {
  args: {
    label: 'GRNs confirmed same day',
    value: '78%',
    delta: { direction: 'up', text: '6 pts', tone: 'positive' },
  },
};
export const DeltaDown: Story = {
  args: {
    label: 'Supplier OTIF',
    value: '82%',
    delta: { direction: 'down', text: '3 pts', tone: 'negative' },
  },
};
export const ValueNegative: Story = {
  args: {
    label: 'Older than 180 days',
    value: '9.4%',
    valueTone: 'negative',
    delta: { direction: 'up', text: '1.2 pts', tone: 'negative' },
  },
};
export const WithIcon: Story = {
  args: {
    label: 'Packages loaded',
    value: '40',
    suffix: '/ 120',
    icon: 'tray-check',
    meter: { percent: 33, measure: 'done' },
    detail: '33% · 80 to go',
  },
};
export const DetailTones: Story = {
  args: { label: 'Receipts', value: '3' },
  render: () => (
    <KpiTiles>
      <KpiTile
        label={'Receipts'}
        value={'3'}
        detail={'2 with discrepancies'}
        detailTone="negative"
      />
      <KpiTile label={'Receipts'} value={'9'} detail={'all matched'} detailTone="positive" />
    </KpiTiles>
  ),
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
