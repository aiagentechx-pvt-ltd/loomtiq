import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfirmGoodsReceiptInput } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const COUNTED = 'Counted, line 1, ITEM-001';
const CONFIRMED_UNREAD = 'The goods receipt is confirmed. Its number could not be read.';
const NOT_KNOWN = /^The server did not answer, so it is not known/;

/** Can lose the answer to the next confirm, and fail each read of a confirmed goods receipt. */
class UnsteadyApi extends MemoryPurchasingApi {
  readonly confirms: ConfirmGoodsReceiptInput[] = [];
  losesNextAnswer = false;
  failsConfirmedReads = false;

  override async confirmGoodsReceipt(command: ConfirmGoodsReceiptInput) {
    this.confirms.push(command);
    const answer = await super.confirmGoodsReceipt(command);
    if (!this.losesNextAnswer) return answer;
    this.losesNextAnswer = false;
    throw new Error('The network dropped.');
  }

  override async goodsReceipt(goodsReceiptId: string) {
    const receipt = await super.goodsReceipt(goodsReceiptId);
    if (this.failsConfirmedReads && receipt?.status === 'confirmed') {
      throw new Error('The network dropped.');
    }
    return receipt;
  }
}

function newApi() {
  return new UnsteadyApi({ currentUserId: receivingSamplePeople.counter.id });
}

/** The receiving page of `api`, with a way to change between its two views. */
function openPage(api: UnsteadyApi) {
  const onConfirmed = vi.fn();
  const page = (view: 'work' | 'review') => (
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={onConfirmed}
        view={view}
      />
    </UiKitProvider>
  );
  const { container, rerender } = render(page('work'));
  const show = (view: 'work' | 'review') => {
    rerender(page(view));
  };
  return { container, onConfirmed, show };
}

/** Saves the draft, opens the review and presses Confirm GRN. */
async function pressConfirm(show: (view: 'review') => void) {
  fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
  await screen.findByText(/^Saved /);
  show('review');
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
}

async function confirmWithFailedRead(api: UnsteadyApi) {
  api.failsConfirmedReads = true;
  const page = openPage(api);
  await pressConfirm(page.show);
  await screen.findByText(CONFIRMED_UNREAD);
  return page;
}

describe('the receiving page after a confirm', () => {
  it('#2478 TC1 lets no discrepancy be added once the goods receipt is confirmed', async () => {
    const { show } = openPage(newApi());
    expect(await screen.findByRole('button', { name: 'Add discrepancy' })).toBeEnabled();
    await pressConfirm(show);
    await screen.findByText(/^Confirmed as GRN-/);

    show('work');

    expect(await screen.findByRole('button', { name: 'Add discrepancy' })).toBeDisabled();
  });

  it('#2478 TC1 lets no discrepancy be added while the draft is being saved', async () => {
    const api = newApi();
    openPage(api);
    await screen.findByRole('textbox', { name: COUNTED });
    vi.spyOn(api, 'saveGoodsReceiptDraft').mockReturnValue(new Promise(() => undefined));

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(screen.getByRole('button', { name: 'Add discrepancy' })).toBeDisabled();
  });

  it('#2478 TC2 says that the receipt is confirmed when it cannot be read again', async () => {
    const api = newApi();
    const { onConfirmed, show } = await confirmWithFailedRead(api);

    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Confirm GRN' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to receiving' })).toBeEnabled();

    show('work');

    expect(await screen.findByText(CONFIRMED_UNREAD)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Review & confirm GRN' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add discrepancy' })).toBeDisabled();
    expect(api.confirms).toHaveLength(1);
  });

  it('#2478 TC3 shows the number once the receipt can be read again', async () => {
    const api = newApi();
    await confirmWithFailedRead(api);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to receiving' })).toBeEnabled();
    });
    expect(screen.getByText(CONFIRMED_UNREAD)).toBeInTheDocument();
    api.failsConfirmedReads = false;

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    const confirmed = await screen.findByText(/^Confirmed as GRN-/);
    expect(document.activeElement).toContainElement(confirmed);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('#2478 TC4 sends the same confirm again when its answer was lost', async () => {
    const api = newApi();
    api.losesNextAnswer = true;
    const { onConfirmed, show } = openPage(api);
    await pressConfirm(show);
    expect(await screen.findByText(NOT_KNOWN)).toBeInTheDocument();
    expect(onConfirmed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    const [lost, repeated] = api.confirms;
    expect(repeated).toEqual(lost);
    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
  });

  it('#2478 TC4 sends the same confirm again when a change was saved with the lost one', async () => {
    const api = newApi();
    api.losesNextAnswer = true;
    const { show } = openPage(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
    await screen.findByText(/^Saved /);
    show('review');
    fireEvent.change(await screen.findByRole('textbox', { name: /^Note/ }), {
      target: { value: '  Two boxes were wet.  ' },
    });
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));
    await screen.findByText(NOT_KNOWN);

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    const [lost, repeated] = api.confirms;
    expect(repeated).toEqual(lost);
    expect(save).toHaveBeenCalledOnce();
  });

  it('#2478 TC5 has no axe violations when the confirmed receipt could not be read', async () => {
    const { container } = await confirmWithFailedRead(newApi());

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });

    expect(violations).toEqual([]);
  });
});
