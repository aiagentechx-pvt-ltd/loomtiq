import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatusChip, type StatusChipProps } from '../components/controls';

const statuses = [
  { word: 'OK', tone: 'success', shape: 'circle' },
  { word: 'Warning', tone: 'warning', shape: 'triangle' },
  { word: 'Defect', tone: 'error', shape: 'diamond' },
  { word: 'Stopped', tone: 'error', shape: 'octagon' },
  { word: 'In progress', tone: 'primary', shape: 'square' },
  { word: 'Idle', tone: 'neutral', shape: 'dashed' },
] as const satisfies readonly (Pick<StatusChipProps, 'tone' | 'shape'> & { word: string })[];

function AllStatuses() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 16 }}>
      {statuses.map((status) => (
        <StatusChip key={status.word} tone={status.tone} shape={status.shape}>
          {status.word}
        </StatusChip>
      ))}
    </div>
  );
}

const meta = {
  title: 'StatusChip',
  component: StatusChip,
  args: { tone: 'success', children: 'OK' },
} satisfies Meta<typeof StatusChip>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ok: Story = { args: { tone: 'success', shape: 'circle', children: 'OK' } };

export const Warning: Story = { args: { tone: 'warning', shape: 'triangle', children: 'Warning' } };

export const Defect: Story = { args: { tone: 'error', shape: 'diamond', children: 'Defect' } };

export const Stopped: Story = { args: { tone: 'error', shape: 'octagon', children: 'Stopped' } };

export const InProgress: Story = {
  args: { tone: 'primary', shape: 'square', children: 'In progress' },
};

export const Idle: Story = { args: { tone: 'neutral', shape: 'dashed', children: 'Idle' } };

export const WithDot: Story = { args: { tone: 'warning', dot: true, children: 'Pending' } };

export const AllStatusesLight: Story = { render: () => <AllStatuses /> };

export const AllStatusesDark: Story = {
  parameters: { uiKit: { colorScheme: 'dark' } },
  render: () => <AllStatuses />,
};
