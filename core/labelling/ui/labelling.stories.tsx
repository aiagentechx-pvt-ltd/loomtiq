import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PrintJobRow } from '@loomtiq/contracts';
import { JobHistoryScreen } from './job-history-screen';
import { MemoryLabellingApi } from './memory-labelling-api';
import { PrintLabelDialog, type LabelSubjectsToPrint } from './print-label-dialog';
import { PrinterScreen } from './printer-screen';

const grants = [{ module: 'labelling', menu: 'printer', actions: ['view', 'save'] }];
const person = { id: '0191a0a0-0000-7000-8000-000000000f01', name: 'Sample Supervisor' };

const jobs: PrintJobRow[] = [
  {
    jobId: '0191a0a0-0000-7000-8000-0000000000b1',
    kind: 'pallet',
    printerName: 'Goods-in 1',
    subjectCode: 'PAL-000123',
    printedBy: person,
    printedAt: '2026-12-01T08:00:00.000Z',
    reprintReason: null,
    reprintReasonLabel: null,
    outcome: 'sent',
  },
  {
    jobId: '0191a0a0-0000-7000-8000-0000000000b2',
    kind: 'pallet',
    printerName: 'Goods-in 1',
    subjectCode: 'PAL-000123',
    printedBy: person,
    printedAt: '2026-12-01T09:30:00.000Z',
    reprintReason: 'damaged',
    reprintReasonLabel: 'Label is damaged',
    outcome: 'failed',
  },
];

const meta: Meta = {
  title: 'Labelling/Printers and print log',
  decorators: [
    (Story) => (
      <div style={{ padding: 24, maxWidth: 1200 }}>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

/** Two printers, one switched off. */
export const Printers: Story = {
  render: () => <PrinterScreen api={new MemoryLabellingApi()} grants={grants} />,
};

/** The print log with a failed reprint. */
export const PrintLog: Story = {
  render: () => <JobHistoryScreen api={new MemoryLabellingApi({ jobs })} />,
};

const palletLabels: LabelSubjectsToPrint = {
  kind: 'pallet',
  subjects: [{ kind: 'handling_unit', id: '0191a0a0-0000-7000-8000-0000000000c1' }],
};

/** First print: printer and copies. */
export const PrintDialog: Story = {
  render: () => (
    <PrintLabelDialog api={new MemoryLabellingApi()} labels={palletLabels} onClose={() => {}} />
  ),
};

/** The subject was printed before, so a reason is required. */
export const ReprintDialog: Story = {
  render: () => (
    <PrintLabelDialog
      api={new MemoryLabellingApi()}
      labels={palletLabels}
      printedBefore
      reasons={[
        { code: 'damaged', label: 'Label damaged' },
        { code: 'lost', label: 'Label lost' },
      ]}
      onClose={() => {}}
    />
  ),
};
