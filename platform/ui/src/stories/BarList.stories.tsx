import type { Meta, StoryObj } from '@storybook/react-vite';
import { BarList } from '../components/bar-list';

const pipeline = [
  { label: 'ASN expected (7 days)', value: '4,820', percent: '100' },
  { label: 'At gate / unloading', value: '690', percent: '14' },
  { label: 'Received, GRN open', value: '1,060', percent: '22' },
  { label: 'In inspection', value: '1,494', percent: '31' },
  { label: 'Released, awaiting putaway', value: '412', percent: '9' },
];

const meta = { title: 'BarList', component: BarList } satisfies Meta<typeof BarList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { rows: pipeline } };

export const NeutralBars: Story = {
  args: { rows: pipeline.map((row) => ({ ...row, tone: 'neutral' as const })) },
};

export const Dark: Story = {
  args: { rows: pipeline },
  parameters: { uiKit: { colorScheme: 'dark' } },
};

export const HiddenShares: Story = { args: { rows: pipeline, shares: 'hidden' } };
