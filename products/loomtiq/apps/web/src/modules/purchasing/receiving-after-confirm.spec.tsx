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
import { CommandNotJudgedError, writeRefusal } from '@loomtiq/write/envelope';

afterEach(cleanup);

const COUNTED = 'Counted, line 1, ITEM-001';
const CONFIRMED_UNREAD = 'The goods receipt is confirmed. Its number could not be read.';
const networkDropped = new Error('The network dropped.');
const NOT_KNOWN =
  /^The server did not answer, so it is not known whether the goods receipt is confirmed/;

/** Can lose the answer to the next confirm, and fail each read of a confirmed goods receipt. */
class UnsteadyApi extends MemoryPurchasingApi {
  readonly confirms: ConfirmGoodsReceiptInput[] = [];
  lostWith: Error | null = null;
  failsConfirmedReads = false;

  override async confirmGoodsReceipt(command: ConfirmGoodsReceiptInput) {
    this.confirms.push(command);
    const answer = await super.confirmGoodsReceipt(command);
    if (this.lostWith === null) return answer;
    const error = this.lostWith;
    this.lostWith = null;
    throw error;
  }

  override async goodsReceipt(goodsReceiptId: string) {
    const receipt = await super.goodsReceipt(goodsReceiptId);
    if (this.failsConfirmedReads && receipt?.status === 'confirmed') {
      throw networkDropped;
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

/** Confirms with an unsaved note; the answer is lost to `error`, and the receipt cannot be read. */
async function confirmWithNothingKnown(error: Error) {
  const api = newApi();
  const page = openPage(api);
  fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
  await screen.findByText(/^Saved /);
  page.show('review');
  fireEvent.change(await screen.findByRole('textbox', { name: /^Note/ }), {
    target: { value: '  Two boxes were wet.  ' },
  });
  api.lostWith = error;
  api.failsConfirmedReads = true;
  fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));
  return { api, ...page };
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
    expect(screen.getByText('The goods receipt number is issued').closest('li')).toHaveTextContent(
      'Done',
    );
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
    const { show } = await confirmWithFailedRead(api);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back to receiving' })).toBeEnabled();
    });
    expect(screen.getByText(CONFIRMED_UNREAD)).toBeInTheDocument();
    api.failsConfirmedReads = false;
    const tryAgain = screen.getByRole('button', { name: 'Try again' });
    tryAgain.focus();

    fireEvent.click(tryAgain);

    const confirmed = await screen.findByText(/^Confirmed as GRN-/);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(confirmed);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    show('work');
    expect(
      await screen.findByRole('group', { name: 'Recorded waiting charge' }),
    ).toBeInTheDocument();
  });

  it('#2478 TC4 shows a confirm that went through although its answer was lost', async () => {
    const api = newApi();
    api.lostWith = networkDropped;
    const { onConfirmed, show } = openPage(api);

    await pressConfirm(show);

    await screen.findByText(/^Confirmed as GRN-/);
    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
  });

  it('#2478 TC4 sends the same confirm again when nothing says whether it went through', async () => {
    const { api, onConfirmed } = await confirmWithNothingKnown(networkDropped);
    expect(await screen.findByText(NOT_KNOWN)).toBeInTheDocument();
    expect(onConfirmed).not.toHaveBeenCalled();
    api.failsConfirmedReads = false;
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    const [lost, repeated] = api.confirms;
    expect(repeated).toEqual(lost);
    expect(save).not.toHaveBeenCalled();
    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
  });

  it('#2478 TC4 refuses an edit made after a lost confirm, and shows the receipt as confirmed', async () => {
    const { api, onConfirmed } = await confirmWithNothingKnown(networkDropped);
    await screen.findByText(NOT_KNOWN);
    api.failsConfirmedReads = false;
    fireEvent.change(screen.getByRole('textbox', { name: /^Note/ }), {
      target: { value: 'Three boxes were wet.' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    expect(
      screen.getByText('Nothing is still expected on this expected receipt.'),
    ).toBeInTheDocument();
    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(api.confirms).toHaveLength(1);
  });

  it('#2478 TC4 shows the receipt as confirmed when a press after a lost confirm is refused', async () => {
    const { api, onConfirmed } = await confirmWithNothingKnown(networkDropped);
    await screen.findByText(NOT_KNOWN);
    api.failsConfirmedReads = false;
    const changed = { code: 'WRITE-003', message: 'The record changed. Reload and try again.' };
    vi.spyOn(api, 'confirmGoodsReceipt').mockResolvedValue(writeRefusal(changed));

    fireEvent.click(screen.getByRole('button', { name: 'Confirm GRN' }));

    await screen.findByText(/^Confirmed as GRN-/);
    expect(onConfirmed).toHaveBeenCalledOnce();
    expect(screen.queryByText(changed.message)).toBeNull();
  });

  it('#2478 TC4 gives the reason when the server turned the confirm away', async () => {
    const reason = 'You may not confirm goods receipts.';
    await confirmWithNothingKnown(new CommandNotJudgedError(403, reason, 'notJudged'));

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
    expect(screen.getByRole('button', { name: 'Confirm GRN' })).toBeEnabled();
  });

  it('#2481 gives the reason when sending the confirm again cannot help', async () => {
    const reason = 'This command was already used with different data.';
    await confirmWithNothingKnown(new CommandNotJudgedError(409, reason, 'alreadySaved'));

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
  });

  it('#2478 TC5 has no axe violations when the confirmed receipt could not be read', async () => {
    const { container } = await confirmWithFailedRead(newApi());

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });

    expect(violations).toEqual([]);
  });
});
