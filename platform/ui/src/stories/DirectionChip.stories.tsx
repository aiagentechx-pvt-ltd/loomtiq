import type { Meta, StoryObj } from '@storybook/react-vite';
import { DirectionChip } from '../components/chips';

function BothDirections() {
  return (
    <div style={{ display: 'flex', gap: 8, padding: 16 }}>
      <DirectionChip direction="in" />
      <DirectionChip direction="out" />
    </div>
  );
}

const meta = {
  title: 'DirectionChip',
  component: DirectionChip,
  args: { direction: 'in' },
} satisfies Meta<typeof DirectionChip>;
export default meta;
type Story = StoryObj<typeof meta>;

export const In: Story = { args: { direction: 'in' } };

export const Out: Story = { args: { direction: 'out' } };

export const BothLight: Story = { render: () => <BothDirections /> };

export const BothDark: Story = {
  parameters: { uiKit: { colorScheme: 'dark' } },
  render: () => <BothDirections />,
};
