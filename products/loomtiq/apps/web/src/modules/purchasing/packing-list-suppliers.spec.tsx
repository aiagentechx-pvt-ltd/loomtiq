import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  InboundBoard,
  MemoryPurchasingApi,
  MemoryPurchasingReadApi,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { pickUploadSupplier } from './packing-list-fixtures';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const newSupplier = {
  id: '0199b2a0-7c31-7abc-8def-030000000099',
  code: 'SUP-099',
  name: 'New Supplier',
};

function uploadApiWith(suppliers: (typeof newSupplier)[]) {
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  vi.spyOn(api, 'openOrderSuppliers').mockResolvedValue({ rows: suppliers });
  return api;
}

async function openUploadOn(board: MemoryPurchasingReadApi, uploadApi: MemoryPurchasingApi) {
  render(
    <UiKitProvider timeZone="UTC">
      <InboundBoard api={board} packingListApi={uploadApi} onOpenRow={vi.fn()} />
    </UiKitProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Upload packing list (Excel)' }));
  return screen.findByRole('dialog', { name: 'Upload packing list' });
}

describe('suppliers of the packing list upload', () => {
  it.each([
    ['TC1', 'a board without the supplier', new MemoryPurchasingReadApi()],
    ['TC2', 'an empty board', new MemoryPurchasingReadApi([])],
  ])('#1192 %s offers a supplier with open order lines on %s', async (_case, _name, board) => {
    const api = uploadApiWith([newSupplier]);
    const templates = vi.spyOn(api, 'packingListTemplate');
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:template'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const dialog = await openUploadOn(board, api);
    expect(
      within(dialog).getByText('Choose a supplier, arrival date and file to preview.'),
    ).toBeInTheDocument();
    await pickUploadSupplier('SUP-099 New Supplier');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Download template' }));

    expect(templates).toHaveBeenCalledWith({ supplierId: newSupplier.id });
  });

  it('#1192 TC1 shows that the suppliers are loading, and picks none beforehand', async () => {
    const api = uploadApiWith([newSupplier]);
    let finishRead = () => {};
    vi.spyOn(api, 'openOrderSuppliers').mockReturnValue(
      new Promise((resolve) => {
        finishRead = () => resolve({ rows: [newSupplier] });
      }),
    );
    const dialog = await openUploadOn(new MemoryPurchasingReadApi(), api);

    expect(await within(dialog).findByText('Loading options')).toBeInTheDocument();
    finishRead();

    await waitFor(() =>
      expect(within(dialog).queryByText('Loading options')).not.toBeInTheDocument(),
    );
    expect(within(dialog).getByRole('button', { name: 'Download template' })).toBeDisabled();
  });

  it('#1192 TC2 says so when no supplier has an open order line', async () => {
    const dialog = await openUploadOn(new MemoryPurchasingReadApi([]), uploadApiWith([]));

    expect(
      await within(dialog).findByText('No supplier has an open order line.'),
    ).toBeInTheDocument();
  });

  it('#1192 TC3 says that the suppliers could not be loaded, and loads them on Try again', async () => {
    const api = uploadApiWith([newSupplier]);
    vi.spyOn(api, 'openOrderSuppliers').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const dialog = await openUploadOn(new MemoryPurchasingReadApi([]), api);

    expect(
      await within(dialog).findByText('The suppliers could not be loaded.'),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));

    await pickUploadSupplier('SUP-099 New Supplier');
    expect(within(dialog).getByRole('button', { name: 'Download template' })).toBeEnabled();
    expect(
      within(dialog).queryByText('The suppliers could not be loaded.'),
    ).not.toBeInTheDocument();
  });
});
