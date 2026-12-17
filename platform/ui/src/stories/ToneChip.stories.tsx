import type { Meta, StoryObj } from '@storybook/react-vite';
import { ToneChip } from '../components/chips';

const categories = [
  { tone: 'indigo', name: 'Allocated' },
  { tone: 'violet', name: 'Reserved' },
  { tone: 'teal', name: 'Plant' },
  { tone: 'cyan', name: 'Fabric' },
  { tone: 'orange', name: 'Trims' },
  { tone: 'rose', name: 'Returns' },
  { tone: 'blue', name: 'Transfers' },
  { tone: 'amber', name: 'Samples' },
] as const;

function AllTones() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 16 }}>
      {categories.map((category) => (
        <ToneChip key={category.tone} tone={category.tone}>
          {category.name}
        </ToneChip>
      ))}
    </div>
  );
}

const meta = {
  title: 'ToneChip',
  component: ToneChip,
  args: { tone: 'indigo', children: 'Allocated' },
} satisfies Meta<typeof ToneChip>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Indigo: Story = { args: { tone: 'indigo', children: 'Allocated' } };

export const Teal: Story = { args: { tone: 'teal', children: 'Plant' } };

export const AllTonesLight: Story = { render: () => <AllTones /> };

export const AllTonesDark: Story = {
  parameters: { uiKit: { colorScheme: 'dark' } },
  render: () => <AllTones />,
};
