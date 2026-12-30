import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inventoryCommandLimits } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type PostingState,
  type ReceivingScreenProps,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

const screenProps = {
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
};

function renderReceiving(
  api: MemoryPurchasingApi,
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
  postings?: PostingState,
) {
  const screenElement = (
    <ReceivingScreen api={api} onConfirmed={vi.fn()} postings={postings} {...screenProps} />
  );
  return render(
    <UiKitProvider colorScheme={colorScheme} timeZone="UTC">
      {screenElement}
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

async function openReview() {
  fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
  await screen.findByRole('heading', { name: /^Review & confirm — ER-/ });
}

function card(name: string) {
  return within(screen.getByRole('region', { name }));
}

function noteField() {
  return screen.getByRole('textbox', { name: /^Note/ });
}

describe('review confirm cards', () => {
  it('RCV-U10 TC1 #2399 TC4 says no approval is needed when every line is within tolerance', async () => {
    renderReceiving(newApi());
    await openReview();

    const approval = card('Approval');
    expect(
      approval.getByText(
        'No approval needed: every line is within tolerance, and little is short, damaged or wrong.',
      ),
    ).toBeInTheDocument();
    expect(approval.queryByRole('list')).toBeNull();
  });

  it('RCV-U10 TC2 shows who submitted and that approval is waiting when a line needs it', async () => {
    renderReceiving(newApi());
    fireEvent.change(await screen.findByLabelText(/^Counted/), { target: { value: '110.000' } });
    await openReview();

    const approval = card('Approval');
    expect(
      approval.getByText(`Submitted by ${receivingSamplePeople.counter.name}`),
    ).toBeInTheDocument();
    expect(approval.getByText('Waiting')).toBeInTheDocument();
    expect(approval.getByText(/beyond tolerance/)).toBeInTheDocument();
  });

  it('RCV-U10 TC3 lists the real effects as On confirm and the missing parts as Not set up', async () => {
    renderReceiving(newApi());
    await openReview();

    const effects = card('What happens on confirm');
    expect(effects.getByText('The goods receipt number is issued')).toBeInTheDocument();
    expect(effects.getByText(/^Accepted quantities post to stock: 100/)).toBeInTheDocument();
    expect(effects.getAllByText('On confirm').length).toBeGreaterThanOrEqual(3);
    expect(effects.getAllByText('Not set up')).toHaveLength(3);
    expect(effects.getByText('Put-away tasks')).toBeInTheDocument();
  });

  it.each([
    [{ failed: 3, pending: 5 }, 'At this branch: 3 failed, 5 waiting', 'Some failed'],
    [{ failed: 0, pending: 2 }, 'At this branch: 0 failed, 2 waiting', 'Connected'],
  ])('#1753 TC1 shows the figures %o of the branch on the review', async (backlog, text, chip) => {
    renderReceiving(newApi(), 'light', { kind: 'ready', backlog });
    await openReview();

    const effects = card('What happens on confirm');
    expect(effects.getByText(text)).toBeInTheDocument();
    expect(effects.getByText(chip)).toBeInTheDocument();
    expect(effects.getAllByText('Not set up')).toHaveLength(2);
  });

  it('#1753 TC2 says Not set up on the review when nothing is connected', async () => {
    renderReceiving(newApi(), 'light', { kind: 'not_connected' });
    await openReview();

    expect(card('What happens on confirm').getAllByText('Not set up')).toHaveLength(3);
  });

  it('#1753 TC3 says no access on the review and shows no figure', async () => {
    renderReceiving(newApi(), 'light', { kind: 'no_access' });
    await openReview();

    const effects = card('What happens on confirm');
    expect(effects.getByText('No access')).toBeInTheDocument();
    expect(effects.queryByText(/failed/)).not.toBeInTheDocument();
  });

  it('#1753 TC4 offers a retry on the review when the figures could not be read', async () => {
    const onRetry = vi.fn();
    renderReceiving(newApi(), 'light', { kind: 'failed', onRetry });
    await openReview();

    const effects = card('What happens on confirm');
    expect(effects.getByText('Could not be loaded')).toBeInTheDocument();
    fireEvent.click(effects.getByRole('button', { name: 'Try again' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('#1753 TC4 shows no figure on the review and keeps the focus while it loads again', async () => {
    const api = newApi();
    const onConfirmed = vi.fn();
    const receiving = (postings: PostingState) => (
      <UiKitProvider colorScheme="light" timeZone="UTC">
        <ReceivingScreen api={api} onConfirmed={onConfirmed} postings={postings} {...screenProps} />
      </UiKitProvider>
    );
    const view = render(receiving({ kind: 'failed', onRetry: vi.fn() }));
    await openReview();
    const retry = card('What happens on confirm').getByRole('button', { name: 'Try again' });
    retry.focus();

    view.rerender(receiving({ kind: 'loading' }));

    const effects = card('What happens on confirm');
    expect(effects.getByText('Loading')).toBeInTheDocument();
    expect(effects.queryByText(/failed/)).not.toBeInTheDocument();
    expect(retry).toHaveFocus();
  });

  it('RCV-U10 TC4 says nothing is posted when the accepted quantity is 0', async () => {
    renderReceiving(newApi());
    fireEvent.change(await screen.findByLabelText(/^Counted/), { target: { value: '0' } });
    await openReview();

    expect(
      card('What happens on confirm').getByText('Nothing is posted to stock'),
    ).toBeInTheDocument();
  });

  it('RCV-U10 TC5 reads Done for the number and the posting after the confirm', async () => {
    renderReceiving(newApi());
    await openReview();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    const effects = card('What happens on confirm');
    expect(effects.getByText(/^Goods receipt GRN-\S+ was issued/)).toBeInTheDocument();
    expect(effects.getByText(/^Posted to stock: 100/)).toBeInTheDocument();
    expect(effects.getAllByText('Done').length).toBeGreaterThanOrEqual(2);
  });

  it('RCV-U10 TC5 does not read Done for the posting when the confirmed receipt has no movement', async () => {
    const api = newApi();
    const read = api.goodsReceipt.bind(api);
    vi.spyOn(api, 'goodsReceipt').mockImplementation(async (id) => {
      const receipt = await read(id);
      return receipt && receipt.status === 'confirmed' ? { ...receipt, movementId: null } : receipt;
    });
    renderReceiving(api);
    await openReview();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    const effects = card('What happens on confirm');
    expect(effects.getByText('Nothing is posted to stock')).toBeInTheDocument();
    expect(effects.queryByText(/^Posted to stock/)).toBeNull();
  });

  it('RCV-U10 TC6 turns off Reject GRN and says why', async () => {
    renderReceiving(newApi());
    await openReview();

    expect(screen.getByRole('radio', { name: 'Full GRN' })).toBeChecked();
    const reject = screen.getByRole('button', { name: 'Reject GRN' });
    expect(reject).toBeDisabled();
    expect(reject).toHaveAccessibleDescription(
      'Not available yet. To drop this draft, use Discard.',
    );
  });

  it('#1744 TC1 shows the saved note when the page is opened again', async () => {
    const api = newApi();
    const firstVisit = renderReceiving(api);
    await openReview();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    fireEvent.change(noteField(), { target: { value: 'Two cartons were wet.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(save).toHaveResolved();
    });
    firstVisit.unmount();

    renderReceiving(api);
    await openReview();

    expect(noteField()).toHaveValue('Two cartons were wet.');
  });

  it('#1744 TC2 keeps the note after a refusal', async () => {
    const api = newApi();
    vi.spyOn(api, 'confirmGoodsReceipt').mockResolvedValue({
      ok: false,
      failure: { code: 'WRITE-001', message: 'The receipt cannot be confirmed now.' },
    });
    renderReceiving(api);
    await openReview();
    fireEvent.change(noteField(), { target: { value: 'Two cartons were wet.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    expect(await screen.findByText('The receipt cannot be confirmed now.')).toBeInTheDocument();
    expect(noteField()).toHaveValue('Two cartons were wet.');
  });

  it('#1744 TC2 shows the note and lets nobody change it after the confirm', async () => {
    renderReceiving(newApi());
    await openReview();
    fireEvent.change(noteField(), { target: { value: 'Two cartons were wet.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    expect(noteField()).toHaveValue('Two cartons were wet.');
    expect(noteField()).toHaveAttribute('readonly');
  });

  it('#1744 TC3 names the limit of the note when the clerk leaves the field, and sends nothing', async () => {
    const api = newApi();
    renderReceiving(api);
    await openReview();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    const confirm = vi.spyOn(api, 'confirmGoodsReceipt');
    const limitText = 'A note is at most 500 characters.';

    fireEvent.change(noteField(), {
      target: { value: 'x'.repeat(inventoryCommandLimits.noteLength + 1) },
    });
    expect(screen.queryByText(limitText)).not.toBeInTheDocument();
    fireEvent.blur(noteField());
    expect(screen.getByText(limitText)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    expect(await screen.findAllByText(limitText)).toHaveLength(2);
    expect(save).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('#1744 TC3 opens the review again with a note that is too long, so that it can be shortened', async () => {
    const api = newApi();
    renderReceiving(api);
    await openReview();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    const longNote = 'x'.repeat(inventoryCommandLimits.noteLength + 1);
    fireEvent.change(noteField(), { target: { value: longNote } });
    fireEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));

    await openReview();

    expect(noteField()).toHaveValue(longNote);
    expect(noteField()).toHaveAccessibleDescription('A note is at most 500 characters.');
    expect(save).not.toHaveBeenCalled();
  });

  it('#1744 TC1 takes no typing until the saved draft is read, so that none is overwritten', async () => {
    const api = newApi();
    renderReceiving(api);
    await openReview();
    let finishRead = () => {};
    const readFinished = new Promise<void>((resolve) => {
      finishRead = resolve;
    });
    const goodsReceipt = api.goodsReceipt.bind(api);
    const readDraft = vi.spyOn(api, 'goodsReceipt').mockImplementation(async (id) => {
      await readFinished;
      return goodsReceipt(id);
    });
    fireEvent.change(noteField(), { target: { value: 'Two cartons were wet.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(readDraft).toHaveBeenCalled();
    });

    expect(noteField()).toHaveAttribute('readonly');
    finishRead();
    await waitFor(() => {
      expect(noteField()).not.toHaveAttribute('readonly');
    });
  });

  async function openReviewWithShortages(quantities: string[], api = newApi(), counted = '90.000') {
    renderReceiving(api);
    fireEvent.change(await screen.findByLabelText(/^Counted/), { target: { value: counted } });
    for (const quantity of quantities) {
      fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
      fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: quantity } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
    }
    await openReview();
  }
  const effectRow = (label: string) =>
    card('What happens on confirm').getByText(label).closest('li');
  const decisions = () => screen.getAllByRole('combobox', { name: /^Decision, / });
  const shownDecisions = () => decisions().map((select) => select.closest('td')?.textContent);
  const KEEP_OPEN = 'Keep open (still expected)';
  const CLAIM = 'Claim from supplier';

  it('#2116 TC1 offers both ways to confirm when something is missing', async () => {
    await openReviewWithShortages(['10']);

    const full = screen.getByRole('radio', { name: 'Full GRN' });
    const partial = screen.getByRole('radio', { name: 'Partial GRN' });
    expect(full).toBeEnabled();
    expect(full).toHaveAccessibleDescription(
      'The expected receipt is closed and missing goods become a claim.',
    );
    expect(partial).toBeEnabled();
    expect(partial).toHaveAccessibleDescription(
      'Confirm what arrived now and keep the rest still expected.',
    );
  });

  it('#2116 TC2 TC8 turns Partial GRN off while nothing is missing, and says why', async () => {
    renderReceiving(newApi());
    await openReview();

    const partial = screen.getByRole('radio', { name: 'Partial GRN' });
    expect(partial).toBeDisabled();
    expect(partial).toHaveAccessibleDescription(
      /A partial receipt needs an expected receipt and a shortage\.$/,
    );
    expect(document.body).not.toHaveTextContent(/backorder/i);
  });

  it('#2116 TC2 turns Partial GRN off when no expected receipt can go on expecting the goods', async () => {
    const api = newApi();
    const read = api.goodsReceipt.bind(api);
    vi.spyOn(api, 'goodsReceipt').mockImplementation(async (id) => {
      const receipt = await read(id);
      return receipt && { ...receipt, expectedReceiptId: null };
    });
    await openReviewWithShortages(['10'], api);

    const partial = screen.getByRole('radio', { name: 'Partial GRN' });
    expect(partial).toBeDisabled();
    expect(partial).toHaveAccessibleDescription(/needs an expected receipt and a shortage/);
  });

  it('#2116 TC3 asks for no approval once the whole shortage is kept open', async () => {
    await openReviewWithShortages(['10']);
    const notNeeded =
      'No approval needed: every line is within tolerance, and little is short, damaged or wrong.';
    expect(card('Approval').queryByText(notNeeded)).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: 'Partial GRN' }));

    expect(card('Approval').getByText(notNeeded)).toBeInTheDocument();
  });

  it('#2116 TC3 TC4 TC6 keeps every shortage open for Partial GRN, and claims them again for Full GRN', async () => {
    await openReviewWithShortages(['6', '4']);
    const stillExpected = /^10 PCS stays expected on the expected receipt/;

    fireEvent.click(screen.getByRole('radio', { name: 'Partial GRN' }));

    expect(shownDecisions()).toEqual([KEEP_OPEN, KEEP_OPEN]);
    expect(screen.getByRole('radio', { name: 'Partial GRN' })).toBeChecked();
    expect(card('What happens on confirm').getByText(stillExpected)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Full GRN' }));

    expect(shownDecisions()).toEqual([CLAIM, CLAIM]);
    expect(screen.getByRole('radio', { name: 'Full GRN' })).toBeChecked();
    expect(card('What happens on confirm').queryByText(stillExpected)).toBeNull();
  });

  it('#2471 TC1 TC2 says that a claim is recorded on confirm, and afterwards that it was', async () => {
    // Within tolerance, so the confirm needs no second person.
    await openReviewWithShortages(['1'], newApi(), '99.000');
    const claim = 'What is claimed from the supplier is recorded as a claim';
    expect(effectRow(claim)).toHaveTextContent('On confirm');

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    const claimed = 'What is claimed from the supplier was recorded as a claim';
    expect(effectRow(claimed)).toHaveTextContent('Done');
  });

  it('#2471 TC2 does not call a claim recorded that was added after the confirm', async () => {
    const api = newApi();
    const receiving = (view: ReceivingScreenProps['view']) => (
      <UiKitProvider colorScheme="light" timeZone="UTC">
        <ReceivingScreen api={api} onConfirmed={vi.fn()} view={view} {...screenProps} />
      </UiKitProvider>
    );
    const page = render(receiving('work'));
    fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
    await screen.findByText(/^Saved /);
    page.rerender(receiving('review'));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    await screen.findByText(/^Confirmed as GRN-/);
    page.rerender(receiving('work'));
    fireEvent.click(await screen.findByRole('button', { name: 'Add discrepancy' }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    page.rerender(receiving('review'));

    expect(effectRow('Nothing is claimed from the supplier')).toHaveTextContent('No claim');
  });

  it('#2471 TC3 says that nothing is claimed once the shortage is kept open', async () => {
    await openReviewWithShortages(['10']);

    fireEvent.click(screen.getByRole('radio', { name: 'Partial GRN' }));

    expect(effectRow('Nothing is claimed from the supplier')).toHaveTextContent('No claim');
  });

  it('#2116 TC5 selects neither way when only some of what is missing is kept open', async () => {
    await openReviewWithShortages(['6', '4']);

    const [firstDecision] = decisions();
    if (!firstDecision) throw new Error('The review has no decision.');
    fireEvent.mouseDown(firstDecision);
    fireEvent.click(await screen.findByTitle(KEEP_OPEN));

    expect(screen.getByRole('radio', { name: 'Full GRN' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Partial GRN' })).not.toBeChecked();
    expect(screen.getByText('Decided line by line')).toBeInTheDocument();
  });

  it('#2116 TC7 chooses a way to confirm with the keyboard', async () => {
    await openReviewWithShortages(['10']);
    const full = screen.getByRole('radio', { name: 'Full GRN' });
    full.focus();

    fireEvent.keyDown(full, { key: 'ArrowRight' });

    const partial = screen.getByRole('radio', { name: 'Partial GRN' });
    expect(partial).toHaveFocus();
    expect(partial).toBeChecked();
    // This layout marks the selected tile with a radio dot, not with colour alone.
    expect(screen.getByRole('radiogroup')).toHaveClass('lq-choice-tiles-rows');
  });

  it('RCV-U10 TC7 asks for a reason before it discards from the card', async () => {
    const api = newApi();
    const discard = vi.spyOn(api, 'discardGoodsReceiptDraft');
    renderReceiving(api);
    await openReview();

    fireEvent.click(
      within(screen.getByRole('region', { name: 'How to confirm' })).getByRole('button', {
        name: 'Discard',
      }),
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Wrong truck' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

    await screen.findByRole('heading', { name: /^ER-\S+ · / });
    expect(discard).toHaveBeenCalledWith(expect.objectContaining({ reason: 'Wrong truck' }));
  });

  it.each(['light', 'dark'] as const)(
    'RCV-U10 TC8 has no axe violations in the %s scheme with both cards showing',
    async (scheme) => {
      const { container } = renderReceiving(newApi(), scheme);
      fireEvent.change(await screen.findByLabelText(/^Counted/), { target: { value: '110.000' } });
      await openReview();
      await screen.findByRole('region', { name: 'Approval' });

      const result = await axe.run(container, { resultTypes: ['violations'] });

      expect(result.violations).toEqual([]);
    },
  );
});
