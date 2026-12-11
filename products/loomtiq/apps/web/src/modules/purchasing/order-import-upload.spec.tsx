import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPurchasingApi,
  PurchaseOrderList,
  orderImportSampleFiles,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function renderList(
  api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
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
});
