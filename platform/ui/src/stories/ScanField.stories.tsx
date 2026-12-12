import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScanField } from '../barcode/scan-field';

const meta = {
  title: 'ScanField',
  component: ScanField,
  args: { labelKey: 'scan.label', onScan: () => undefined },
} satisfies Meta<typeof ScanField>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const Disabled: Story = { args: { disabled: true } };
