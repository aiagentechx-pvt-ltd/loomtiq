import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPurchasingApi,
  PurchaseOrderList,
  orderImportSampleFiles,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';
import { expectKitTable } from './kit-table-assertions';

afterEach(() => {
  cleanup();
});

function renderList(
  api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
  options: { colorScheme?: UiKitProviderProps['colorScheme'] } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <PurchaseOrderList api={api} orderImportApi={api} onOpenOrder={vi.fn()} />
    </UiKitProvider>,
  );
}

async function openUpload() {
  await screen.findByRole('table', { name: 'Purchase orders' });
  await userEvent.click(screen.getByRole('button', { name: 'Upload purchase orders' }));
  expect(await screen.findByRole('dialog', { name: 'Upload purchase orders' })).toBeInTheDocument();
}

async function fillSourceAndFile(fileName: string) {
  await userEvent.type(screen.getByLabelText(/Source system/), 'oms');
  await userEvent.upload(
    screen.getByLabelText('Purchase order file'),
    new File(['sample'], fileName, { type: 'text/csv' }),
  );
}

describe('purchase order import upload', () => {
  it('#294 TC1 refused rows show issues and commit is disabled', async () => {
    renderList();
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.bad);
    const rows = await screen.findByRole('table', { name: 'Import rows' });
    expect(within(rows).getByText('ITEM-999')).toBeInTheDocument();
    expect(within(rows).getByText('No item has this code.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Commit' })).toBeDisabled();
  });

  it('#294 TC2 a clean file commits and the orders appear', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    renderList(api);
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.clean);
    await screen.findByRole('table', { name: 'Orders' });
    await userEvent.click(screen.getByRole('button', { name: 'Commit' }));
    expect(await screen.findByText(/PO-77: Created/)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Purchase orders' });
    await waitFor(() => {
      expect(within(table).getByRole('button', { name: 'PO-77' })).toBeInTheDocument();
    });
  });

  it('#1312 TC5 names the rows without a price or an expected date, and still offers the commit', async () => {
    renderList();
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.noPrices);

    expect(await screen.findByText('Rows without a unit price: 12')).toBeInTheDocument();
    expect(screen.getByText('Rows without an expected date: 2')).toBeInTheDocument();
    expect(screen.getByText('Row numbers: 3, 5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Commit' })).toBeEnabled();
  });

  it('#1312 TC5 lists the first ten row numbers and counts the rest', async () => {
    renderList();
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.noPrices);

    const noPrice = await screen.findByText('Rows without a unit price: 12');
    expect(noPrice.closest('[role="status"]')).toHaveTextContent(
      'Row numbers: 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 and 2 more',
    );
  });

  it('#1312 TC6 says that a price without a currency will not be saved', async () => {
    renderList();
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.noPrices);

    const noCurrency = await screen.findByText(
      'Rows whose unit price will not be saved, because they have no currency: 1',
    );
    expect(noCurrency.closest('[role="status"]')).toHaveTextContent('Row numbers: 14');
  });

  it('#1312 TC5 shows no such warning for a complete file', async () => {
    renderList();
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.clean);

    await screen.findByRole('table', { name: 'Import rows' });
    expect(screen.queryByText(/Row numbers:/)).not.toBeInTheDocument();
  });

  it('#1326 TC3 names the columns the import does not read, and still offers the commit', async () => {
    renderList();
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.unusedHeaders);

    const notice = await screen.findByText('Columns the import does not read: 2');
    expect(notice.closest('[role="status"]')).toHaveTextContent('Unit prise, Remarks');
    expect(screen.getByRole('button', { name: 'Commit' })).toBeEnabled();
  });

  it('#1326 TC4 shows which two columns stand for one field', async () => {
    const twoColumns =
      'The file has more than one column for "Unit price": "Unit price", "Unit Price". Keep one.';
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    vi.spyOn(api, 'previewOrderImport').mockResolvedValue({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'file', message: twoColumns }],
      },
    });
    renderList(api);
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.clean);

    expect(await screen.findByText(twoColumns)).toBeInTheDocument();
  });

  it('#294 TC3 a replayed file shows already arrived', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    renderList(api);
    await openUpload();
    await fillSourceAndFile(orderImportSampleFiles.clean);
    await screen.findByRole('table', { name: 'Orders' });
    await userEvent.click(screen.getByRole('button', { name: 'Commit' }));
    expect(await screen.findByText(/PO-77: Created/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Upload purchase orders' }));
    await fillSourceAndFile(orderImportSampleFiles.clean);
    await screen.findByRole('table', { name: 'Orders' });
    await userEvent.click(screen.getByRole('button', { name: 'Commit' }));
    expect(await screen.findByText(/PO-77: Already arrived/)).toBeInTheDocument();
  });

  it.each(['Decimal separator', 'Date format'])(
    '#1211 TC1 shows the name of the %s field, and its box has the same name',
    async (name) => {
      renderList();
      await openUpload();

      const label = screen.getByText(name, { selector: 'label' });
      expect(label).toHaveAttribute('for', screen.getByRole('combobox', { name }).id);
    },
  );

  it('#1211 TC2 opens the file picker from its button and shows the chosen name once', async () => {
    renderList();
    await openUpload();
    const input = screen.getByLabelText('Purchase order file');
    const opened = vi.spyOn(input, 'click');

    await userEvent.click(screen.getByRole('button', { name: 'Choose file' }));
    await fillSourceAndFile(orderImportSampleFiles.clean);

    expect(opened).toHaveBeenCalledOnce();
    expect(input).toHaveAttribute('hidden');
    expect(await screen.findAllByText(orderImportSampleFiles.clean)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Choose file' })).toHaveAccessibleDescription(
      `Purchase order file ${orderImportSampleFiles.clean}`,
    );
  });

  it('#1211 TC2 previews the same file again when it is chosen again', async () => {
    const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
    const preview = vi.spyOn(api, 'previewOrderImport');
    renderList(api);
    await openUpload();
    await userEvent.type(screen.getByLabelText(/Source system/), 'oms');
    const file = new File(['sample'], orderImportSampleFiles.clean, { type: 'text/csv' });

    await userEvent.upload(screen.getByLabelText('Purchase order file'), file);
    await screen.findByRole('table', { name: 'Import rows' });
    await userEvent.upload(screen.getByLabelText('Purchase order file'), file);

    await waitFor(() => {
      expect(preview).toHaveBeenCalledTimes(2);
    });
  });

  it.each([
    { table: 'Import rows', numbers: ['Row', 'Quantity'] },
    { table: 'Orders', numbers: ['Lines'] },
  ])(
    '#1211 TC3 draws $table as a kit table with its numbers at the end of the cell',
    async ({ table: name, numbers }) => {
      renderList();
      await openUpload();
      await fillSourceAndFile(orderImportSampleFiles.clean);

      await expectKitTable(name, numbers);
    },
  );

  it.each(['light', 'dark'] as const)(
    '#1211 TC3 has no axe violations in the open dialog in %s',
    async (colorScheme) => {
      renderList(undefined, { colorScheme });
      await openUpload();
      await fillSourceAndFile(orderImportSampleFiles.clean);
      await screen.findByRole('table', { name: 'Import rows' });

      const dialog = screen.getByRole('dialog', { name: 'Upload purchase orders' });
      const results = await axe.run(dialog, { resultTypes: ['violations'] });

      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});
