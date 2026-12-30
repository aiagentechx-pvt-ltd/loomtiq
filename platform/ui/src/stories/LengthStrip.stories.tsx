import type { Meta, StoryObj } from '@storybook/react-vite';
import { LengthStrip } from '../components/length-strip';

const meta = {
  title: 'LengthStrip',
  component: LengthStrip,
} satisfies Meta<typeof LengthStrip>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Marks: Story = {
  args: {
    label: 'Marks along the length, 0 to 91 m',
    length: { value: '91', unit: 'MTR' },
    marks: [
      { place: '8', tone: 'rose', label: '4 pts' },
      { place: '22', tone: 'amber', label: '2 pts' },
      { place: '47.5', tone: 'rose', label: '3 pts' },
      { place: '63', tone: 'rose', label: '4 pts' },
      { place: '80', tone: 'neutral', label: '1 pt' },
    ],
  },
};

export const MarksDark: Story = {
  args: Marks.args,
  parameters: { uiKit: { colorScheme: 'dark' } },
};

/** Marks at one place, and close to each other, are stacked. */
export const CloseTogether: Story = {
  args: {
    label: 'Marks along the length, 0 to 91 m',
    length: { value: '91', unit: 'MTR' },
    marks: [
      { place: '0', tone: 'amber', label: '2 pts' },
      { place: '45', tone: 'rose', label: '4 pts' },
      { place: '45', tone: 'amber', label: '2 pts' },
      { place: '47', tone: 'neutral', label: '1 pt' },
      { place: '91', tone: 'rose', label: '3 pts' },
    ],
  },
};

export const NoMarks: Story = {
  args: {
    label: 'Marks along the length, 0 to 91 m',
    length: { value: '91', unit: 'MTR' },
    marks: [],
  },
};
