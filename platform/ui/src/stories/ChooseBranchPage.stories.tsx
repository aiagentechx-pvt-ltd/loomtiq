import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChooseBranchPage, type ChooseBranchOption } from '../shell/choose-branch-page';

const four: ChooseBranchOption[] = [
  { id: 'b1001', code: '1001', name: 'Riverside plant', division: 'Processing' },
  { id: 'b1002', code: '1002', name: 'Hillside plant', division: 'Assembly' },
  { id: 'b1004', code: '1004', name: 'Northgate assembly plant', division: 'Packing' },
  { id: 'b1007', code: '1007', name: 'Oakdale dyeing unit', division: 'Knitting' },
];

const fourteen: ChooseBranchOption[] = [
  ...four,
  { id: 'b1018', code: '1018', name: 'Northgate processing plant', division: 'Processing' },
  ...Array.from({ length: 9 }, (_, index) => ({
    id: `b11${index}`,
    code: `11${index}0`,
    name: `Plant ${index + 1}`,
    division: 'Assembly',
  })),
];

const meta = {
  title: 'ChooseBranchPage',
  component: ChooseBranchPage,
  args: {
    employee: { name: 'Priya Nair', code: '104382' },
    branches: four,
    onOpen: () => undefined,
    onSignOut: () => undefined,
    environment: 'Production',
    businessDate: '18/11/2026',
    version: '4.12',
    companyName: 'Example Industries',
    supportEmail: 'support@example.com',
  },
} satisfies Meta<typeof ChooseBranchPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NothingChosen: Story = {};
export const Opening: Story = { args: { opening: 'b1001' } };
export const LongList: Story = { args: { branches: fourteen } };
export const BranchTakenAway: Story = {
  args: {
    branches: four.filter((branch) => branch.id !== 'b1002'),
    lost: { name: 'Hillside plant' },
  },
};
export const OpenFailed: Story = { args: { failed: true } };
export const DefaultNotSaved: Story = {
  args: { defaultNotSaved: 'The default branch was not saved. Try again.' },
};
