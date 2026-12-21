import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purchasingCommandErrors, receivedUnitErrors } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type ReceivingScreenProps,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

function renderReceiving(
  api: MemoryPurchasingApi,
  options: Pick<ReceivingScreenProps, 'view' | 'onViewChange'> & {
    colorScheme?: UiKitProviderProps['colorScheme'];
  } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
        view={options.view}
        onViewChange={options.onViewChange}
      />
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

const workHeading = /^ER-\S+ · /;
const reviewHeading = /^Review & confirm — ER-/;

async function openReview() {
  fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
  await screen.findByRole('heading', { name: reviewHeading });
}

function pressConfirm() {
  fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));
}

function countedInput() {
  return screen.getByLabelText(/^Counted/);
}

describe('review and confirm page', () => {
  it('RCV-U7 TC1 saves once and then shows the review with its crumb, steps and Back', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    const onViewChange = vi.fn();
    renderReceiving(api, { onViewChange });
    await screen.findByRole('heading', { name: workHeading });

    await openReview();

    expect(save).toHaveBeenCalledTimes(1);
    expect(onViewChange).toHaveBeenCalledExactlyOnceWith('review');
    expect(screen.getByRole('navigation', { name: 'Receiving progress' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to receiving' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review & confirm GRN' })).toBeNull();
    expect(screen.getByText(/Saved \d{2}:\d{2}/)).toBeInTheDocument();
  });

  it('#868 TC1 marks Confirm GRN as the current step on the review page and Unload & scan on the work page', async () => {
    renderReceiving(newApi());
    await screen.findByRole('heading', { name: workHeading });
    const workSteps = within(screen.getByRole('navigation', { name: 'Receiving progress' }));
    await waitFor(() => {
      expect(workSteps.getByText('Unload & scan')).toHaveAttribute('aria-current', 'step');
    });
    expect(workSteps.getByText('Confirm GRN')).not.toHaveAttribute('aria-current');

    await openReview();

    const reviewSteps = within(screen.getByRole('navigation', { name: 'Receiving progress' }));
    expect(reviewSteps.getByText('Confirm GRN')).toHaveAttribute('aria-current', 'step');
    expect(reviewSteps.getByText('Unload & scan')).not.toHaveAttribute('aria-current');
  });

  it('RCV-U7 TC2 stays on the receiving page for a bad quantity and for another clerk’s open draft', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await screen.findByRole('heading', { name: workHeading });

    fireEvent.change(countedInput(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    expect(await screen.findByText('Enter a valid counted quantity.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: reviewHeading })).toBeNull();

    fireEvent.change(countedInput(), { target: { value: '55.000' } });
    save.mockResolvedValueOnce({ ok: false, failure: purchasingCommandErrors.draftAlreadyOpen });
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    expect(await screen.findByText(/already being received/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: reviewHeading })).toBeNull();
    expect(countedInput()).toHaveValue('55.000');
  });

  it('PUR-F3 TC1 shows the refusal of a changed expected receipt in place, with the pallets, and keeps what was typed', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await screen.findByRole('heading', { name: workHeading });

    fireEvent.change(countedInput(), { target: { value: '55.000' } });
    save.mockResolvedValueOnce({
      ok: false,
      failure: {
        ...receivedUnitErrors.expectedReceiptHasReceivedUnits,
        fields: [
          {
            field: 'expectedReceiptId',
            message: `${receivedUnitErrors.expectedReceiptHasReceivedUnits.message} (pallets PAL-1, PAL-2)`,
          },
        ],
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(
      await screen.findByText(/Discard the draft to start over.*PAL-1, PAL-2/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: reviewHeading })).toBeNull();
    expect(countedInput()).toHaveValue('55.000');
  });

  it('RCV-U7 TC3 sends the confirm once when Confirm GRN is pressed twice', async () => {
    const api = newApi();
    const confirm = vi.spyOn(api, 'confirmGoodsReceipt');
    renderReceiving(api);
    await openReview();

    pressConfirm();
    pressConfirm();

    await screen.findByText(/Confirmed as GRN-/);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('RCV-U7 TC6 keeps the edits when Back to receiving is pressed', async () => {
    renderReceiving(newApi());
    await screen.findByRole('heading', { name: workHeading });
    fireEvent.change(countedInput(), { target: { value: '96.500' } });
    await openReview();

    fireEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));

    await screen.findByRole('heading', { name: workHeading });
    expect(countedInput()).toHaveValue('96.500');
  });

  it('RCV-U7 TC7 shows the confirmed number and offers no editing after the confirm', async () => {
    renderReceiving(newApi());
    await openReview();

    pressConfirm();

    const status = await screen.findByText(/Confirmed as GRN-/);
    expect(status.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm GRN' })).toBeNull();
  });

  it('RCV-U7 TC8 asks for the discard reason in the review footer and returns to the receiving page', async () => {
    const api = newApi();
    const discard = vi.spyOn(api, 'discardGoodsReceiptDraft');
    renderReceiving(api);
    await openReview();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Reason/), {
      target: { value: 'Wrong truck' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));

    await screen.findByRole('heading', { name: workHeading });
    expect(discard).toHaveBeenCalledWith(expect.objectContaining({ reason: 'Wrong truck' }));
    expect(screen.getByText('Not saved yet')).toBeInTheDocument();
  });

  it('RCV-U7 TC9 keeps the review open and shows the refusal while the unloading timer is open', async () => {
    const api = newApi();
    vi.spyOn(api, 'confirmGoodsReceipt').mockResolvedValue({
      ok: false,
      failure: purchasingCommandErrors.unloadingStillOpen,
    });
    renderReceiving(api);
    await openReview();

    pressConfirm();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      purchasingCommandErrors.unloadingStillOpen.message,
    );
    expect(screen.getByRole('heading', { name: reviewHeading })).toBeInTheDocument();
    expect(screen.queryByText(/Confirmed as GRN-/)).toBeNull();
  });

  it('RCV-U7 TC10 shows the receiving page when the review is asked for with no draft', async () => {
    const api = newApi();
    renderReceiving(api, { view: 'review' });

    expect(await screen.findByRole('heading', { name: workHeading })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back to receiving' })).toBeNull();
  });

  it('RCV-U7 TC10 shows the review at once when the draft is already open', async () => {
    const api = newApi();
    renderReceiving(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
    await screen.findByText(/^Saved \d{2}:\d{2}$/);
    cleanup();
    renderReceiving(api, { view: 'review' });

    expect(await screen.findByRole('heading', { name: reviewHeading })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/Draft started \d{2}:\d{2}/)).toBeInTheDocument();
    });
  });

  it('RCV-U7 TC10 stays on receiving when a draft is saved after opening the review link with no draft', async () => {
    const onViewChange = vi.fn();
    renderReceiving(newApi(), { view: 'review', onViewChange });
    await screen.findByRole('heading', { name: workHeading });

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText(/^Saved \d{2}:\d{2}$/);

    expect(screen.getByRole('heading', { name: workHeading })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: reviewHeading })).toBeNull();
    expect(onViewChange).toHaveBeenCalledExactlyOnceWith('work');
  });

  it('RCV-U7 TC12 moves focus to the title of the page that opens', async () => {
    renderReceiving(newApi());
    await screen.findByRole('heading', { name: workHeading });

    await openReview();
    expect(screen.getByRole('heading', { name: reviewHeading })).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));
    expect(await screen.findByRole('heading', { name: workHeading })).toHaveFocus();
  });

  it('RCV-U7 TC13 moves focus to the confirmed alert, which the receiving page shows again after Back', async () => {
    renderReceiving(newApi());
    await openReview();

    pressConfirm();

    const confirmed = (await screen.findByText(/Confirmed as GRN-/)).closest('[tabindex="-1"]');
    expect(confirmed).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Back to receiving' }));
    await screen.findByRole('heading', { name: workHeading });
    expect(screen.getByText(/Confirmed as GRN-/)).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    'RCV-U7 TC11 has no axe violations in the %s scheme on the review, with a refusal showing',
    async (scheme) => {
      const api = newApi();
      vi.spyOn(api, 'confirmGoodsReceipt').mockResolvedValue({
        ok: false,
        failure: purchasingCommandErrors.unloadingStillOpen,
      });
      const { container } = renderReceiving(api, { colorScheme: scheme });
      await openReview();
      pressConfirm();
      await screen.findByRole('alert');

      const result = await axe.run(container, { resultTypes: ['violations'] });

      expect(result.violations).toEqual([]);
    },
  );
});

/** The tile whose label is `label`: its text is the label, the value and the detail. */
function tileText(label: string): string {
  const labelNode = screen.getByText(label);
  return labelNode.parentElement?.textContent ?? '';
}

describe('review tiles', () => {
  it('RCV-U8 TC1 shows the five tiles with the expected and received totals and the packages declared and weighed', async () => {
    renderReceiving(newApi());
    await screen.findByRole('button', { name: 'Review & confirm GRN' });
    await openReview();

    const labels = ['Expected', 'Received', 'Short', 'Quantity mismatch', 'Damaged'];
    await waitFor(() => {
      expect(tileText('Expected')).toContain('Packages declared: 5');
    });
    for (const label of labels) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(tileText('Expected')).toContain('100');
    expect(tileText('Received')).toContain('100');
    expect(tileText('Received')).toContain('Packages weighed: 3 of 5');
  });

  it('RCV-U8 TC2 and TC3 show the short percent with its tolerance when the lines share one', async () => {
    renderReceiving(newApi());
    fireEvent.change(await screen.findByLabelText(/^Counted/), { target: { value: '96' } });
    await openReview();

    await waitFor(() => {
      expect(tileText('Short')).toContain('−4.0% (tol. 5%)');
    });
  });

  it('RCV-U8 TC4 counts the packages beyond weight tolerance', async () => {
    renderReceiving(newApi());
    await openReview();

    await waitFor(() => {
      expect(tileText('Quantity mismatch')).toContain('Packages beyond weight tolerance');
    });
    const tile = within(screen.getByText('Quantity mismatch').parentElement ?? document.body);
    expect(tile.getByText('2')).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    'RCV-U8 TC6 has no axe violations in the %s scheme with the five tiles showing',
    async (scheme) => {
      const { container } = renderReceiving(newApi(), { colorScheme: scheme });
      await openReview();
      await screen.findByText('Packages declared: 5');

      const result = await axe.run(container, { resultTypes: ['violations'] });

      expect(result.violations).toEqual([]);
    },
  );
});
