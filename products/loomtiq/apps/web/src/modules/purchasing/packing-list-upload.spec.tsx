import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purchasingMessages } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  packingListSampleCommandId,
  packingListSampleFiles,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { WriteErrorCode, writeErrorMessage } from '@loomtiq/write/envelope';
import { expectKitTable } from './kit-table-assertions';
import { chooseArrival, openUpload, renderBoard, uploadNamed } from './packing-list-fixtures';

afterEach(() => {
  cleanup();
});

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

  it('#1312 TC5 names the rows without a weight, and still offers the import', async () => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.noWeights);

    const netWeight = (await screen.findByText('Rows without a net weight: 2')).closest(
      '[role="status"]',
    );
    expect(netWeight).toHaveTextContent('Row numbers: 1, 2');
    expect(screen.getByText('Rows without a gross weight: 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled();
  });

  it('#1326 TC3 names the columns the import does not read, and still offers the import', async () => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.unusedHeaders);

    const notice = await screen.findByText('Columns the import does not read: 1');
    expect(notice.closest('[role="status"]')).toHaveTextContent('Net wieght');
    expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled();
  });

  it('#1326 TC4 shows which two columns stand for one field', async () => {
    const twoColumns =
      'The file has more than one column for "Net weight": "Net weight", "Net Weight". Keep one.';
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    vi.spyOn(api, 'previewPackingList').mockResolvedValue({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'file', message: twoColumns }],
      },
    });
    renderBoard(api);
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);

    expect(await screen.findByText(twoColumns)).toBeInTheDocument();
  });

  it.each([
    { file: packingListSampleFiles.clean, shown: '2026-12-01' },
    { file: packingListSampleFiles.noWeights, shown: '—' },
  ])('#1312 TC7 shows $shown as the document date of $file', async ({ file, shown }) => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(file);

    const label = await screen.findByText('Supplier document date');
    expect(label.parentElement).toHaveTextContent(shown);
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

    await openUpload();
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

  it.each(['Decimal separator', 'Date format'])(
    '#1209 TC1 shows the name of the %s field, and its box has the same name',
    async (name) => {
      renderBoard();
      await openUpload();

      const label = screen.getByText(name, { selector: 'label' });
      expect(label).toHaveAttribute('for', screen.getByRole('combobox', { name }).id);
    },
  );

  it('#1209 TC2 shows the name of the chosen file once, without the box of the browser', async () => {
    renderBoard();
    await openUpload();
    await chooseArrival('2026-12-10');
    const input = screen.getByLabelText('Packing list file');
    const opened = vi.spyOn(input, 'click');

    await userEvent.click(screen.getByRole('button', { name: 'Choose file' }));
    await uploadNamed(packingListSampleFiles.clean);

    expect(opened).toHaveBeenCalledOnce();
    expect(input).toHaveAttribute('hidden');
    expect(await screen.findAllByText(packingListSampleFiles.clean)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Choose file' })).toHaveAccessibleDescription(
      `Packing list file ${packingListSampleFiles.clean}`,
    );
  });

  it('#1209 TC2 previews the same file again when it is chosen again', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const preview = vi.spyOn(api, 'previewPackingList');
    renderBoard(api);
    await openUpload();
    await chooseArrival('2026-12-10');
    const file = new File(['sample'], packingListSampleFiles.clean, { type: 'text/csv' });

    await userEvent.upload(screen.getByLabelText('Packing list file'), file);
    await screen.findByRole('table', { name: 'Package rows' });
    await userEvent.upload(screen.getByLabelText('Packing list file'), file);

    await waitFor(() => {
      expect(preview).toHaveBeenCalledTimes(2);
    });
  });

  it.each([
    { table: 'Package rows', numbers: ['Row', 'Quantity'] },
    { table: 'Order lines', numbers: ['Line', 'Line sum', 'Open', 'Already declared'] },
  ])(
    '#1209 TC3 draws $table as a kit table with its numbers at the end of the cell',
    async ({ table: name, numbers }) => {
      renderBoard();
      await openUpload();
      await chooseArrival('2026-12-10');
      await uploadNamed(packingListSampleFiles.clean);

      await expectKitTable(name, numbers);
    },
  );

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

  it.each(['light', 'dark'] as const)(
    '#1209 TC3 has no axe violations in the open dialog in %s',
    async (colorScheme) => {
      renderBoard(undefined, { colorScheme });
      await openUpload();
      await chooseArrival('2026-12-10');
      await uploadNamed(packingListSampleFiles.clean);
      await screen.findByRole('table', { name: 'Package rows' });

      const dialog = screen.getByRole('dialog', { name: 'Upload packing list' });
      const results = await axe.run(dialog, { resultTypes: ['violations'] });

      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );

  it.each(['light', 'dark'] as const)(
    '#1312 TC5 has no axe violations with the warnings shown in %s',
    async (colorScheme) => {
      renderBoard(undefined, { colorScheme });
      await openUpload();
      await chooseArrival('2026-12-10');
      await uploadNamed(packingListSampleFiles.noWeights);
      await screen.findByText('Rows without a net weight: 2');

      const dialog = screen.getByRole('dialog', { name: 'Upload packing list' });
      const results = await axe.run(dialog, { resultTypes: ['violations'] });

      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});
