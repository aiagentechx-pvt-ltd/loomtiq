import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checklist } from '../components/checklist';

const dispatchChecks = [
  { key: 'pack', label: 'Every lot packed on the packing list', state: 'done' as const },
  {
    key: 'load',
    label: 'All packages on the truck',
    state: 'warning' as const,
    detail: '40 of 80 packages loaded',
  },
  { key: 'seal', label: 'Seal scanned after loading', state: 'pending' as const },
];

const gateInChecks = [
  { key: 'qr', label: 'Gate pass QR is genuine', state: 'done' as const },
  { key: 'plate', label: 'Number plate photo matches the vehicle', state: 'done' as const },
  {
    key: 'weight',
    label: 'Weighbridge within 1%',
    state: 'warning' as const,
    detail: '+60 kg (+0.4%) over declared gross',
  },
  { key: 'driver', label: 'Driver ID photo', state: 'pending' as const },
];

const meta = { title: 'Checklist', component: Checklist } satisfies Meta<typeof Checklist>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Done: Story = {
  args: {
    rows: [{ key: 'seal', label: 'Seal recorded and intact', state: 'done' }],
  },
};

export const Warning: Story = {
  args: {
    rows: [
      {
        key: 'weight',
        label: 'Weighbridge within tolerance',
        state: 'warning',
        detail: '+0.4% over empty weight',
      },
    ],
  },
};

export const Pending: Story = {
  args: {
    rows: [{ key: 'photo', label: 'Two loading photos', state: 'pending' }],
  },
};

export const BeforeDispatch: Story = {
  args: { rows: dispatchChecks },
};

export const GateInChecks: Story = {
  args: { rows: gateInChecks },
};
