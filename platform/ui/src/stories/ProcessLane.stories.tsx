import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProcessLane } from '../components/process-lane';

const supplierSteps = [
  {
    key: 'accept',
    label: 'Accept PO',
    description: 'Revisions block dispatch until answered',
    href: '#accept',
  },
  {
    key: 'pack',
    label: 'Packing list & labels',
    description: 'Manual or Excel, barcode + RFID labels',
    href: '#pack',
  },
  {
    key: 'load',
    label: 'Load vehicle',
    description: 'Scan-to-load, seal, photos, weight',
    href: '#load',
  },
  {
    key: 'gate',
    label: 'Dispatch gate pass',
    description: 'Signed QR, ASN to factory, GPS tracked',
    href: '#gate',
  },
] as const;

const hubSteps = [
  {
    key: 'source',
    label: 'Source changes',
    description: 'Items, suppliers, units, POs, BOM, PO changes, costs',
  },
  {
    key: 'adapter',
    label: 'Adapter reads',
    description: 'API, change events, files or database views — on change or on schedule',
  },
  {
    key: 'map',
    label: 'Map & check',
    description: 'Source codes and units become Loomtiq ones; bad records wait, the rest go on',
    href: '#map',
  },
  {
    key: 'ready',
    label: 'Ready in Loomtiq',
    description: 'POs open for ASN, gate entry and GRN',
    href: '#ready',
  },
] as const;

const meta = {
  title: 'ProcessLane',
  component: ProcessLane,
  args: { steps: [...supplierSteps] },
} satisfies Meta<typeof ProcessLane>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LinkedFlow: Story = {};

export const MixedLinks: Story = {
  args: { steps: [...hubSteps] },
};
