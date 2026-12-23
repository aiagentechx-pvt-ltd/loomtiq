import { fireEvent, render, screen, within, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import {
  InboundBoard,
  MemoryPurchasingApi,
  packingListSampleFiles,
  receivingSamplePeople,
  type ReplaceReceiptApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';
import { pickOption } from './new-expected-receipt-fixtures';

/** The inbound board with the upload; `replaceApi` is given only to a person who may void. */
export function renderBoard(
  api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
  options: { colorScheme?: UiKitProviderProps['colorScheme']; replaceApi?: ReplaceReceiptApi } = {},
): RenderResult {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <InboundBoard
        api={api}
        packingListApi={api}
        replaceApi={options.replaceApi}
        onOpenRow={vi.fn()}
      />
    </UiKitProvider>,
  );
}

/** Opens the upload and picks a supplier, as every import starts. */
export async function openUpload() {
  await screen.findByRole('table', { name: 'Inbound' });
  await userEvent.click(screen.getByRole('button', { name: 'Upload packing list (Excel)' }));
  await pickUploadSupplier();
}

/** Picks a supplier in the upload dialog, not in the filter of the board under it. */
export async function pickUploadSupplier(name = 'SUP-002 Second Supplier') {
  const dialog = await screen.findByRole('dialog', { name: 'Upload packing list' });
  await pickOption(within(dialog).getByRole('combobox', { name: /^Supplier/ }), name);
}

/** PlainDateField: open the picker and pick the day by its YYYY-MM-DD title. */
export async function chooseArrival(dateText: string) {
  await userEvent.click(screen.getByLabelText(/Expected arrival/));
  const day = await screen.findByTitle(dateText);
  fireEvent.click(day);
}

export async function uploadNamed(fileName: string) {
  const input = screen.getByLabelText('Packing list file');
  const file = new File(['sample'], fileName, { type: 'text/csv' });
  await userEvent.upload(input, file);
}

export const ALREADY_ON = 'This document is already on ER-0001.';

/** The upload with a file whose document is on the submitted receipt ER-0001. */
export async function previewLiveDocument(
  api: MemoryPurchasingApi,
  options: Parameters<typeof renderBoard>[1] = { replaceApi: api },
) {
  const view = renderBoard(api, options);
  await openUpload();
  await chooseArrival('2026-12-10');
  await uploadNamed(packingListSampleFiles.liveReceipt);
  await screen.findByText(ALREADY_ON);
  return view;
}

/** In tests both open dialogs get the same title id, so the newest is found by its text. */
export async function replaceDialog() {
  await screen.findByText('Replace ER-0001');
  const dialog = screen.getAllByRole('dialog').at(-1);
  if (!dialog) throw new Error('The replace dialog is not open.');
  return dialog;
}

export async function openReplace() {
  await userEvent.click(screen.getByRole('button', { name: 'Replace it' }));
  return replaceDialog();
}
