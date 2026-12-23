import { cleanup, render, screen, within } from '@testing-library/react';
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

afterEach(cleanup);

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
    const dialog = await openUploadOn(board, uploadApiWith([newSupplier]));

    await pickUploadSupplier('SUP-099 New Supplier');
    expect(within(dialog).getByRole('button', { name: 'Download template' })).toBeEnabled();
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
