import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purchasingMessages } from '@loomtiq/contracts';
import {
  InboundBoard,
  MemoryPurchasingApi,
  packingListSampleCommandId,
  packingListSampleFiles,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';
import { WriteErrorCode, writeErrorMessage } from '@loomtiq/write/envelope';

afterEach(() => {
  cleanup();
});

function renderBoard(
  api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
  options: { colorScheme?: UiKitProviderProps['colorScheme'] } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <InboundBoard api={api} packingListApi={api} onOpenRow={vi.fn()} />
    </UiKitProvider>,
  );
}

async function openUpload() {
  await screen.findByRole('table', { name: 'Inbound' });
  await userEvent.click(screen.getByRole('button', { name: 'Upload packing list (Excel)' }));
  expect(await screen.findByRole('dialog', { name: 'Upload packing list' })).toBeInTheDocument();
}

/** PlainDateField: open the picker and pick the day by its YYYY-MM-DD title. */
async function chooseArrival(dateText: string) {
  await userEvent.click(screen.getByLabelText(/Expected arrival/));
  const day = await screen.findByTitle(dateText);
  fireEvent.click(day);
}

async function uploadNamed(fileName: string) {
  const input = screen.getByLabelText('Packing list file');
  const file = new File(['sample'], fileName, { type: 'text/csv' });
  await userEvent.upload(input, file);
}

describe('packing list upload', () => {
  it('PUR-T10f TC1 opens the dialog with empty arrival, template download and file choices', async () => {
    renderBoard();
    await openUpload();

    const arrival = screen.getByLabelText(/Expected arrival/);
    expect(arrival).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Download template' })).toBeInTheDocument();
    expect(screen.getByLabelText('Packing list file')).toHaveAttribute(
      'accept',
      expect.stringContaining('.xlsx'),
    );
    expect(screen.getByLabelText('Decimal separator')).toBeInTheDocument();
    expect(screen.getByLabelText('Date format')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it('PUR-T10f TC2 lists refused rows with reasons and disables Import', async () => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.bad);

    const rows = await screen.findByRole('table', { name: 'Package rows' });
    expect(within(rows).getByText('P-02')).toBeInTheDocument();
    expect(within(rows).getByText(/at most 0 decimals/)).toBeInTheDocument();
    expect(within(rows).getByText(/KGM/)).toBeInTheDocument();
    expect(within(rows).getByText(/H87/)).toBeInTheDocument();
    expect(within(rows).getByText('P-04')).toBeInTheDocument();
    expect(
      within(rows).getByText('No open line of this supplier matches this purchase order and item.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it('PUR-T10f TC3 shows quantities exactly as the preview sent them', async () => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);

    const rows = await screen.findByRole('table', { name: 'Package rows' });
    expect(within(rows).getByText('40 PCS')).toBeInTheDocument();
    expect(within(rows).getByText('60 PCS')).toBeInTheDocument();
    const lines = screen.getByRole('table', { name: 'Order lines' });
    expect(within(lines).getAllByText('100 PCS')).toHaveLength(2);
    expect(within(lines).getByText('0 PCS')).toBeInTheDocument();
  });

  it('PUR-T10f TC4 imports with the preview command id and shows the receipt package count', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const commit = vi.spyOn(api, 'commitPackingList');
    renderBoard(api);
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    await screen.findByRole('table', { name: 'Package rows' });

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    await waitFor(() => {
      expect(commit).toHaveBeenCalled();
    });
    const sent = commit.mock.calls[0]?.[0];
    expect(sent?.request.commandId).toBe(packingListSampleCommandId);
    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();
  });

  it('#1189 TC2 shows why the server refused the import', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    vi.spyOn(api, 'commitPackingList').mockResolvedValue({
      ok: false,
      failure: {
        code: WriteErrorCode.invalid,
        message: writeErrorMessage(WriteErrorCode.invalid),
        fields: [{ field: 'lines', message: purchasingMessages.tooManyPackages }],
      },
    });
    renderBoard(api);
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    await screen.findByRole('table', { name: 'Package rows' });

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText(purchasingMessages.tooManyPackages)).toBeInTheDocument();
  });

  it('#748 TC5 an import raises the Active tab count by one', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const { activeTotal } = await api.inboundSummary();
    renderBoard(api);
    await screen.findByRole('tab', { name: `Active (${activeTotal})` });
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    await screen.findByRole('table', { name: 'Package rows' });

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByRole('tab', { name: `Active (${activeTotal + 1})` })).toBeVisible();
  });

  it('PUR-T10f TC5 a second upload of the same file shows the same receipt', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    renderBoard(api);
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    await screen.findByRole('table', { name: 'Package rows' });
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Upload packing list (Excel)' }));
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    await screen.findByRole('table', { name: 'Package rows' });
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();
  });

  it('PUR-T10f TC6 shows each line sum, open quantity and already-declared exactly', async () => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    const lines = await screen.findByRole('table', { name: 'Order lines' });
    const cells = within(lines)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual(expect.arrayContaining(['100 PCS', '100 PCS', '0 PCS']));
  });

  it('PUR-T10f TC7 shows the suggested mapping and re-previews after confirm', async () => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.mappingIncomplete);

    expect(await screen.findByLabelText('Column mapping')).toBeInTheDocument();
    expect(screen.getByText(/Quantity: Qty/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Use suggested mapping' }));
    await screen.findByRole('table', { name: 'Package rows' });
    expect(screen.queryByLabelText('Column mapping')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled();
  });

  it.each(['light', 'dark'] as const)(
    'PUR-T10f TC9 has no axe violations in %s',
    async (scheme) => {
      const { container } = renderBoard(
        new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
        { colorScheme: scheme },
      );
      await openUpload();
      await chooseArrival('2026-12-10');
      await uploadNamed(packingListSampleFiles.clean);
      await screen.findByRole('table', { name: 'Package rows' });
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});
