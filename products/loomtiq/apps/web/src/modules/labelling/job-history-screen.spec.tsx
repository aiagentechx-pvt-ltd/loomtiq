import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PrintJobRow } from '@loomtiq/contracts';
import { JobHistoryScreen, MemoryLabellingApi } from '@loomtiq/labelling/ui';
import { makeApi, renderInKit, SUBJECT_ID } from './labelling-fixtures';

const row: PrintJobRow = {
  jobId: '0191a0a0-0000-7000-8000-0000000000b1',
  kind: 'pallet',
  printerName: 'Goods-in 1',
  subjectCode: 'PAL-000123',
  printedBy: { id: SUBJECT_ID, name: 'Asha' },
  printedAt: '2026-12-01T08:00:00.000Z',
  reprintReason: 'damaged',
  reprintReasonLabel: 'Label is damaged',
  outcome: 'failed',
};

describe('PRT-11 job history screen', () => {
  it('PRT-11 shows each printed label with its printer, person, reason and result', async () => {
    renderInKit(<JobHistoryScreen api={new MemoryLabellingApi({ jobs: [row] })} />);
    expect(await screen.findByText('PAL-000123')).toBeTruthy();
    expect(screen.getByText('Goods-in 1')).toBeTruthy();
    expect(screen.getByText('Asha')).toBeTruthy();
    expect(screen.getByText('Label is damaged')).toBeTruthy();
    expect(screen.getByText('Not printed')).toBeTruthy();
  });

  it('#921 TC6 shows the reprint reason in words, never its code', async () => {
    renderInKit(<JobHistoryScreen api={new MemoryLabellingApi({ jobs: [row] })} />);
    expect(await screen.findByText('Label is damaged')).toBeTruthy();
    expect(screen.queryByText('damaged')).toBeNull();
  });

  it('PRT-11 shows the error state with Try again when the read fails', async () => {
    const listJobs = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ rows: [row], nextPageToken: null });
    renderInKit(<JobHistoryScreen api={makeApi({ listJobs })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('PAL-000123')).toBeTruthy();
  });
});
