import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscardGoodsReceiptDraftInput } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';

afterEach(cleanup);

const networkDropped = new Error('The network dropped.');
const NOT_KNOWN = /^The server did not answer, so it is not known whether the draft is discarded/;

const screenProps = {
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
  onConfirmed: vi.fn(),
};

/** Can lose the next discard before or after it is stored, and fail the reads. */
class UnsteadyDiscardApi extends MemoryPurchasingApi {
  readonly discards: DiscardGoodsReceiptDraftInput[] = [];
  lostWith: Error | null = null;
  storesLost = false;
  failsReads = false;

  override async discardGoodsReceiptDraft(command: DiscardGoodsReceiptDraftInput) {
    this.discards.push(command);
    if (this.lostWith === null) return super.discardGoodsReceiptDraft(command);
    const error = this.lostWith;
    this.lostWith = null;
    if (this.storesLost) await super.discardGoodsReceiptDraft(command);
    throw error;
  }

  override async goodsReceipt(goodsReceiptId: string) {
    if (this.failsReads) throw networkDropped;
    return super.goodsReceipt(goodsReceiptId);
  }
}

/** The page's own button: a closed dialog, with its Discard, stays in the test's document. */
function pageButton(name: string): HTMLElement {
  const button = screen
    .getAllByRole('button', { name })
    .find((candidate) => candidate.closest('[role="dialog"]') === null);
  if (!button) throw new Error(`The page has no button ${name}.`);
  return button;
}

/** Opens the receiving page and saves a draft. */
async function openSaved() {
  const api = new UnsteadyDiscardApi({ currentUserId: receivingSamplePeople.counter.id });
  const { container } = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen api={api} {...screenProps} />
    </UiKitProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
  await screen.findByText(/^Saved /);
  return { api, container };
}

/** Confirms the discard dialog, with `reason` typed when one is given. */
async function discard(reason?: string) {
  fireEvent.click(pageButton('Discard'));
  const dialog = within(await screen.findByRole('dialog', { name: 'Discard this draft?' }));
  if (reason !== undefined) {
    fireEvent.change(dialog.getByLabelText(/^Reason/), { target: { value: reason } });
  }
  fireEvent.click(dialog.getByRole('button', { name: 'Discard' }));
}

describe('a discard on the receiving page without an answer', () => {
  it('#2486 TC1 TC2 says that it is not known, and sends the same discard again', async () => {
    const { api } = await openSaved();
    api.lostWith = networkDropped;
    await discard('Wrong delivery');
    expect(await screen.findByText(NOT_KNOWN)).toBeInTheDocument();
    expect(pageButton('Save draft')).toBeEnabled();

    await discard();

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(api.discards).toHaveLength(2);
    expect(api.discards[1]).toEqual(api.discards[0]);
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
  });

  it('#2486 TC1 shows a discard that went through although its answer was lost', async () => {
    const { api } = await openSaved();
    api.lostWith = networkDropped;
    api.storesLost = true;

    await discard('Wrong delivery');

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
    expect(pageButton('Save draft')).toBeEnabled();
  });

  it('#2486 TC2 settles another reason after a discard that went through', async () => {
    const { api } = await openSaved();
    api.lostWith = networkDropped;
    api.storesLost = true;
    api.failsReads = true;
    await discard('Wrong delivery');
    expect(await screen.findByText(NOT_KNOWN)).toBeInTheDocument();
    api.failsReads = false;

    await discard('Counted twice');

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(api.discards[1]?.commandId).not.toBe(api.discards[0]?.commandId);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('#2486 TC3 gives the reason when the server turned the discard away', async () => {
    const { api } = await openSaved();
    const reason = 'You may not discard goods receipts.';
    api.lostWith = new CommandNotJudgedError(403, reason);

    await discard('Wrong delivery');

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
    expect(pageButton('Discard')).toBeEnabled();

    await discard();

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(api.discards[1]).toEqual(api.discards[0]);
  });

  it('#2486 gives the reason of a refusal, and a new command id next', async () => {
    const { api } = await openSaved();
    const reason = 'A discard needs a reason.';
    vi.spyOn(MemoryPurchasingApi.prototype, 'discardGoodsReceiptDraft').mockResolvedValueOnce({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'reason', message: reason }],
      },
    });
    await discard();
    expect(await screen.findByText(reason)).toBeInTheDocument();

    await discard();

    await waitFor(() => {
      expect(api.discards).toHaveLength(2);
    });
    expect(api.discards[1]?.commandId).not.toBe(api.discards[0]?.commandId);
  });

  it('#2486 gives a new command id after one that was used already', async () => {
    const { api } = await openSaved();
    const reason = 'This command was already used with different data.';
    api.lostWith = new CommandNotJudgedError(409, reason, 'alreadySaved');
    await discard('Wrong delivery');
    expect(await screen.findByText(reason)).toBeInTheDocument();

    await discard();

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(api.discards[1]?.commandId).not.toBe(api.discards[0]?.commandId);
  });

  it('#2486 has no axe violations when it is not known whether the draft is discarded', async () => {
    const { api, container } = await openSaved();
    api.lostWith = networkDropped;
    await discard('Wrong delivery');
    await screen.findByText(NOT_KNOWN);

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });

    expect(violations).toEqual([]);
  });
});
