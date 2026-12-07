import type { Meta, StoryObj } from '@storybook/react-vite';
import { FactList } from '../components/fact-list';

const meta = { title: 'FactList', component: FactList } satisfies Meta<typeof FactList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RollFacts: Story = {
  args: {
    entries: [
      { key: 'item', label: 'Item', value: 'TW-2/1-140 Navy' },
      { key: 'lot', label: 'Lot · shade', value: 'L-2291 · A' },
      { key: 'length', label: 'Length · width', value: '92.4 m · 58"' },
      { key: 'points', label: '4-point', value: '6.2 · grade A' },
      { key: 'bin', label: 'Bin', value: 'F-B07-03' },
      { key: 'held', label: 'Held for', value: 'CO-8812 · BPO-3391' },
      { key: 'note', label: 'Note', value: null },
      {
        key: 'history',
        label: 'Latest event',
        value: 'Allocated to CO-8812 · by planner Meena',
        wide: true,
      },
    ],
  },
};
