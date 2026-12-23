import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import {
  packingListErrors,
  purchasingCommandErrors,
  purchasingLimits,
  purchasingMessages,
} from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  packingListSampleCommandId,
  packingListSampleFiles,
  receivingSampleIds,
  receivingSamplePeople,
  type PackingListPreviewRequest,
} from '@loomtiq/purchasing/ui';
import { chooseArrival, openUpload, renderBoard, uploadNamed } from './packing-list-fixtures';

afterEach(() => {
  cleanup();
});

const REASON = 'The supplier sent a corrected list.';
const ALREADY_ON = 'This document is already on ER-0001.';

const OTHER_RECEIPT_ID = '0199b2a0-7c31-7abc-8def-120000000009';
const previewRequest: PackingListPreviewRequest['request'] = {
  supplierId: receivingSampleIds.supplier,
  expectedArrivalDate: '2026-12-10',
  vehicleRef: null,
  fileFormat: 'csv',
  decimalSeparator: '.',
  dateFormat: 'YYYY-MM-DD',
  mapping: { fields: {}, attributes: {} },
  replaces: null,
};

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
  const reason = within(dialog).getByRole('textbox', { name: /Reason/ });
  await userEvent.clear(reason);
  await userEvent.type(reason, REASON);
  await userEvent.click(within(dialog).getByRole('button', { name: /Void and import$/ }));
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
      request: previewRequest,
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

  it('PUR-T10g TC4 sends the same command id again after the answer to an import is lost', async () => {
    const api = newApi();
    renderBoard(api, { replaceApi: api });
    await openUpload();
    await chooseArrival('2026-12-10');
    await uploadNamed(packingListSampleFiles.clean);
    await screen.findByRole('table', { name: 'Package rows' });
    const commits = vi
      .spyOn(api, 'commitPackingList')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const boardReads = vi.spyOn(api, 'inboundBoard');
    boardReads.mockClear();

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/result of the import is not known/)).toBeInTheDocument();
    expect(boardReads).toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: /Import$/ }));

    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();
    const [firstId, secondId] = commits.mock.calls.map(([sent]) => sent.request.commandId);
    expect(secondId).toBe(firstId);
  });

  it('PUR-T10g TC2 says the receipt is voided when the answer to the import after it is lost', async () => {
    const api = newApi();
    vi.spyOn(api, 'commitPackingList').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const boardReads = vi.spyOn(api, 'inboundBoard');
    await previewLiveDocument(api);
    boardReads.mockClear();

    await confirmReplace();

    expect(await screen.findByText('ER-0001 is now voided.')).toBeInTheDocument();
    expect(screen.getByText(/result of the import is not known/)).toBeInTheDocument();
    expect(boardReads).toHaveBeenCalled();
  });

  it('PUR-T10g TC2 stays open until the file is imported once the receipt is voided', async () => {
    const api = newApi();
    await previewLiveDocument(api);
    const previewNow = api.previewPackingList.bind(api);
    let finishPreview = () => {};
    const held = new Promise<void>((resolve) => {
      finishPreview = resolve;
    });
    const previews = vi.spyOn(api, 'previewPackingList').mockImplementation(async (request) => {
      await held;
      return previewNow(request);
    });

    await confirmReplace();
    await waitFor(() => expect(previews).toHaveBeenCalled());
    expect(screen.getByLabelText(/Vehicle/)).toBeDisabled();
    expect(screen.getByLabelText('Packing list file')).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByText('Packing list file')).toBeInTheDocument();
    finishPreview();

    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();
  });

  it('PUR-T10g TC2 never opens a slow read of one receipt over the notice of another', async () => {
    const api = newApi();
    const readNow = api.expectedReceipt.bind(api);
    let finishRead = () => {};
    const held = new Promise<void>((resolve) => {
      finishRead = resolve;
    });
    vi.spyOn(api, 'expectedReceipt').mockImplementation(async (id) => {
      await held;
      return readNow(id);
    });
    await previewLiveDocument(api);
    await userEvent.click(screen.getByRole('button', { name: 'Replace it' }));
    const live = await api.previewPackingList({
      request: previewRequest,
      file: new File(['sample'], packingListSampleFiles.liveReceipt),
    });
    if (!live.ok) throw new Error('The sample file has no preview.');
    vi.spyOn(api, 'previewPackingList').mockResolvedValue({
      ok: true,
      preview: {
        ...live.preview,
        liveReceipt: { id: OTHER_RECEIPT_ID, number: 'ER-0009', status: 'submitted' },
      },
    });

    await userEvent.type(screen.getByLabelText(/Vehicle/), 'T');
    await screen.findByText('This document is already on ER-0009.');
    finishRead();
    await held;

    await waitFor(() => expect(screen.getByRole('button', { name: 'Replace it' })).toBeEnabled());
    expect(screen.queryByText(/^Replace ER-/)).not.toBeInTheDocument();
  });

  it.each([
    [purchasingCommandErrors.expectedReceiptVoided, /Someone else already voided ER-0001/],
    [{ code: 'WRITE-003', message: 'Your save was not applied.' }, /Someone else changed ER-0001/],
  ])('PUR-T10g TC3 imports nothing by itself after $code', async (failure, words) => {
    const api = newApi();
    vi.spyOn(api, 'voidExpectedReceipt').mockResolvedValue({ ok: false, failure });
    const commits = vi.spyOn(api, 'commitPackingList');
    await previewLiveDocument(api);

    await confirmReplace();

    const notice = await screen.findByText(words);
    await waitFor(() => expect(document.activeElement).toContainElement(notice));
    expect(commits).not.toHaveBeenCalled();
  });

  it('PUR-T10g TC3 says why a person was turned away, and keeps the dialog open', async () => {
    const api = newApi();
    vi.spyOn(api, 'voidExpectedReceipt').mockRejectedValue(
      new CommandNotJudgedError(403, 'You do not have access to this.'),
    );
    await previewLiveDocument(api);

    await confirmReplace();

    const dialog = await replaceDialog();
    expect(await within(dialog).findByText('You do not have access to this.')).toBeInTheDocument();
  });

  it('PUR-T10g TC3 repeats a void with the same command id after its answer was lost', async () => {
    const api = newApi();
    const voids = vi
      .spyOn(api, 'voidExpectedReceipt')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await previewLiveDocument(api);

    await confirmReplace();
    await screen.findByText(/not known whether ER-0001 was voided/);
    await confirmReplace();

    expect(await screen.findByText(/Imported ER-0002 with 2 packages/)).toBeInTheDocument();
    const [firstId, secondId] = voids.mock.calls.map(([command]) => command.commandId);
    expect(secondId).toBe(firstId);
  });

  it('PUR-T10g TC3 says why a reason is refused', async () => {
    const api = newApi();
    await previewLiveDocument(api);
    const dialog = await openReplace();

    await userEvent.click(within(dialog).getByRole('textbox', { name: /Reason/ }));
    await userEvent.paste('x'.repeat(purchasingLimits.reasonLength + 1));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Void and import' }));

    expect(await within(dialog).findByText(purchasingMessages.reasonTooLong)).toBeInTheDocument();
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
