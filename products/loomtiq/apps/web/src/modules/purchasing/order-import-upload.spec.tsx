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

  it('#1211 TC2 shows the name of the chosen file once, without the box of the browser', async () => {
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

      const table = await screen.findByRole('table', { name });

      expect(table).toHaveClass('lq-plan-table');
      expect(within(screen.getByRole('region', { name })).getByRole('table')).toBe(table);
      const headings = within(table).getAllByRole('columnheader');
      const isAtTheEnd = (cell: Element) => cell.classList.contains('lq-qty');
      expect(headings.filter(isAtTheEnd).map((heading) => heading.textContent)).toEqual(numbers);
      const [firstRow] = within(table).getAllByRole('row').slice(1);
      const cells = [...(firstRow?.children ?? [])];
      expect(cells.map(isAtTheEnd)).toEqual(headings.map(isAtTheEnd));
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
