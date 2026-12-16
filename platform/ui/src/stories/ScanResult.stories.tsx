import type { Meta, StoryObj } from '@storybook/react-vite';
import { ScanResult } from '../barcode/scan-result';

const lastScans = [
  {
    key: 'scan-1',
    code: 'ROLL-1042',
    word: 'OK',
    tone: 'ok',
    at: '2026-12-16T08:41:00.000Z',
  },
  {
    key: 'scan-2',
    code: 'ROLL-1041',
    word: 'Warning',
    tone: 'warning',
    at: '2026-12-16T08:39:00.000Z',
  },
  {
    key: 'scan-3',
    code: 'ROLL-1040',
    word: 'Defect',
    tone: 'problem',
    at: '2026-12-16T08:12:00.000Z',
  },
] as const;

const meta = {
  title: 'ScanResult',
  component: ScanResult,
  args: {
    word: 'OK',
    detail: 'Roll accepted for receiving.',
    tone: 'ok',
  },
} satisfies Meta<typeof ScanResult>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ok: Story = {};

export const Warning: Story = {
  args: {
    tone: 'warning',
    word: 'Warning',
    detail: 'Length is short by 0.4 m.',
  },
};

export const Problem: Story = {
  args: {
    tone: 'problem',
    word: 'Defect',
    detail: '46 points per 100 m² · limit 40',
  },
};

export const WithUndo: Story = {
  args: {
    tone: 'ok',
    word: 'OK',
    detail: 'Lot L-2305 is on TRK-7720.',
    undo: { onUndo: () => undefined },
  },
};

export const WithLastScans: Story = {
  args: {
    lastScans: [...lastScans],
  },
};

export const LastScansEmpty: Story = {
  args: {
    lastScans: [],
  },
};
