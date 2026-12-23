import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { packingListErrors, purchasingCommandErrors } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  packingListSampleCommandId,
  packingListSampleFiles,
  receivingSampleIds,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { chooseArrival, openUpload, renderBoard, uploadNamed } from './packing-list-fixtures';

afterEach(() => {
  cleanup();
});

const REASON = 'The supplier sent a corrected list.';
const ALREADY_ON = 'This document is already on ER-0001.';

const newApi = () => new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });

/** The upload with a file whose document is on the submitted receipt ER-0001. */
async function previewLiveDocument(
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
async function replaceDialog() {
  await screen.findByText('Replace ER-0001');
  const dialog = screen.getAllByRole('dialog').at(-1);
  if (!dialog) throw new Error('The replace dialog is not open.');
  return dialog;
}

async function openReplace() {
  await userEvent.click(screen.getByRole('button', { name: 'Replace it' }));
  return replaceDialog();
}

async function confirmReplace() {
  const dialog = await openReplace();
  await userEvent.type(within(dialog).getByRole('textbox', { name: /Reason/ }), REASON);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Void and import' }));
}

describe('replacing the receipt a packing list corrects', () => {
  it('PUR-T10g TC1 says which receipt the document is on and offers to replace it', async () => {
    await previewLiveDocument(newApi());

    expect(screen.getByRole('button', { name: 'Replace it' })).toBeEnabled();
    const dialog = await openReplace();
    expect(within(dialog).getByText(/This voids ER-0001/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Void and import' })).toBeDisabled();
  });

  it('PUR-T10g TC1 offers no replacement to a person who may not void', async () => {
    await previewLiveDocument(newApi(), {});

    expect(screen.queryByRole('button', { name: 'Replace it' })).not.toBeInTheDocument();
  });

  it('PUR-T10g TC1 says so when the receipt cannot be read, and opens no dialog', async () => {
    const api = newApi();
    vi.spyOn(api, 'expectedReceipt').mockRejectedValue(new TypeError('Failed to fetch'));
    await previewLiveDocument(api);

    await userEvent.click(screen.getByRole('button', { name: 'Replace it' }));

    expect(
      await screen.findByText('The receipt could not be read. Try again.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Replace ER-0001')).not.toBeInTheDocument();
  });

  it('PUR-T10g TC1 previews again on Try again when the server did not answer', async () => {
    const api = newApi();
    vi.spyOn(api, 'previewPackingList').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderBoard(api, { replaceApi: api });
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.liveReceipt);

    expect(await screen.findByText('The server did not answer.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(ALREADY_ON)).toBeInTheDocument();
  });

  it('PUR-T10g TC2 voids the receipt once and imports the file once with the new command id', async () => {
    const api = newApi();
    const voids = vi.spyOn(api, 'voidExpectedReceipt');
    const previews = vi.spyOn(api, 'previewPackingList');
    const commits = vi.spyOn(api, 'commitPackingList');
    await previewLiveDocument(api);

    await confirmReplace();

    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();
    expect(voids).toHaveBeenCalledOnce();
    expect(voids).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedReceiptId: receivingSampleIds.expectedReceipt,
        reason: REASON,
      }),
    );
    expect(commits).toHaveBeenCalledOnce();
    const secondPreview = await previews.mock.results.at(-1)?.value;
    const sentId = commits.mock.calls[0]?.[0].request.commandId;
    expect(sentId).toBe(secondPreview.preview.commandId);
    expect(sentId).not.toBe(packingListSampleCommandId);
  });

  it('PUR-T10g TC2 imports nothing when the file no longer previews cleanly after the void', async () => {
    const api = newApi();
    const commits = vi.spyOn(api, 'commitPackingList');
    await previewLiveDocument(api);
    const refused = await newApi().previewPackingList({
      request: {
        supplierId: receivingSampleIds.supplier,
        expectedArrivalDate: '2026-12-10',
        vehicleRef: null,
        fileFormat: 'csv',
        decimalSeparator: '.',
        dateFormat: 'YYYY-MM-DD',
        mapping: { fields: {}, attributes: {} },
        replaces: null,
      },
      file: new File(['sample'], packingListSampleFiles.bad),
    });
    vi.spyOn(api, 'previewPackingList').mockResolvedValue(refused);

    await confirmReplace();

    expect(
      await screen.findByText(/not imported yet, but ER-0001 is now voided/),
    ).toBeInTheDocument();
    expect(commits).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it('PUR-T10g TC2 looks again when the answer to the void is lost, and then imports', async () => {
    const api = newApi();
    const sendVoid = api.voidExpectedReceipt.bind(api);
    vi.spyOn(api, 'voidExpectedReceipt').mockImplementation(async (command) => {
      await sendVoid(command);
      throw new TypeError('Failed to fetch');
    });
    const commits = vi.spyOn(api, 'commitPackingList');
    await previewLiveDocument(api);

    await confirmReplace();

    expect(await screen.findByText(/not known whether ER-0001 was voided/)).toBeInTheDocument();
    expect(screen.queryByText(ALREADY_ON)).not.toBeInTheDocument();
    expect(commits).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();
  });

  it('PUR-T10g TC3 shows why a receipt in use cannot be voided and imports nothing', async () => {
    const api = newApi();
    vi.spyOn(api, 'voidExpectedReceipt').mockResolvedValue({
      ok: false,
      failure: purchasingCommandErrors.expectedReceiptInUse,
    });
    const commits = vi.spyOn(api, 'commitPackingList');
    await previewLiveDocument(api);

    await confirmReplace();

    const dialog = await replaceDialog();
    expect(
      await within(dialog).findByText(
        'Receiving has started on this expected receipt, so it cannot be voided.',
      ),
    ).toBeInTheDocument();
    expect(commits).not.toHaveBeenCalled();
  });

  it.each([
    [packingListErrors.documentInUse, /already carries this document number/],
    [purchasingCommandErrors.idempotencyConflict, /already sent with different content/],
  ])('PUR-T10g TC4 explains $code on import and offers to replace', async (failure, words) => {
    const api = newApi();
    renderBoard(api, { replaceApi: api });
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    await screen.findByRole('table', { name: 'Package rows' });
    vi.spyOn(api, 'commitPackingList').mockResolvedValue({ ok: false, failure });
    const previewNow = api.previewPackingList.bind(api);
    vi.spyOn(api, 'previewPackingList').mockImplementation(({ request }) =>
      previewNow({ request, file: new File(['sample'], packingListSampleFiles.liveReceipt) }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Replace it' })).toBeEnabled();
  });

  it('PUR-T10g TC4 says so when the answer to an import is lost, and lets it be sent again', async () => {
    const api = newApi();
    await previewLiveDocument(api, {});
    vi.spyOn(api, 'commitPackingList').mockRejectedValue(new TypeError('Failed to fetch'));

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByText(/result of the import is not known/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /Import$/ })).toBeEnabled());
  });

  it.each(['light', 'dark'] as const)(
    'PUR-T10g TC5 has no axe violations in %s',
    async (colorScheme) => {
      const api = newApi();
      await previewLiveDocument(api, { colorScheme, replaceApi: api });
      await openReplace();

      const results = await axe.run(
        { include: ['[role=dialog]'] },
        { resultTypes: ['violations'] },
      );

      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});
