import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiscardGoodsReceiptDraftInput, SaveGoodsReceiptDraftInput } from '@loomtiq/contracts';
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
  readonly saves: SaveGoodsReceiptDraftInput[] = [];
  lostWith: Error | null = null;
  storesLost = false;
  failsReads = false;
  failsLoads = false;

  override async saveGoodsReceiptDraft(command: SaveGoodsReceiptDraftInput) {
    this.saves.push(command);
    return super.saveGoodsReceiptDraft(command);
  }

  override async discardGoodsReceiptDraft(command: DiscardGoodsReceiptDraftInput) {
    this.discards.push(command);
    if (this.lostWith === null) return super.discardGoodsReceiptDraft(command);
    const error = this.lostWith;
    this.lostWith = null;
    if (this.storesLost) await super.discardGoodsReceiptDraft(command);
    throw error;
  }

  override async expectedReceipt(id: string) {
    if (this.failsLoads) throw networkDropped;
    return super.expectedReceipt(id);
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

const countField = () => screen.getByRole('textbox', { name: 'Counted, line 1, ITEM-001' });

/** Saves a draft with a count of 98, 2 short and a photo, types a note on the review, and discards it. */
async function discardFilledDraft(api: UnsteadyDiscardApi) {
  fireEvent.change(countField(), { target: { value: '98.000' } });
  fireEvent.click(pageButton('Add discrepancy'));
  const form = within(await screen.findByRole('dialog', { name: /discrepancy/i }));
  fireEvent.change(form.getByLabelText(/^Quantity/), { target: { value: '2' } });
  fireEvent.click(form.getByRole('button', { name: 'Add' }));
  fireEvent.change(screen.getByLabelText('Receipt photos'), {
    target: { files: [new File(['x'], 'box.jpg', { type: 'image/jpeg' })] },
  });
  await screen.findByText('box.jpg');
  fireEvent.click(pageButton('Review & confirm GRN'));
  fireEvent.change(await screen.findByRole('textbox', { name: /^Note/ }), {
    target: { value: 'Two boxes were wet.' },
  });
  await discard('Wrong delivery');
  await screen.findByText('Not saved yet');
  expect(api.saves.at(-1)).toMatchObject({
    photoFileIds: [expect.any(String)],
    lines: [{ countedQuantity: { value: '98.000' }, discrepancies: [expect.anything()] }],
  });
}

/** The screen in a host that keeps the view, as the web page does in its address. */
function PageWithAddress({ api }: { api: UnsteadyDiscardApi }) {
  const [view, setView] = useState<'work' | 'review'>('work');
  return (
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <p>Address: {view}</p>
      <ReceivingScreen api={api} {...screenProps} view={view} onViewChange={setView} />
    </UiKitProvider>
  );
}

describe('the receiving page after a discard', () => {
  it('#2491 TC1 TC2 starts from the expected receipt and saves a new goods receipt', async () => {
    const { api } = await openSaved();
    await discardFilledDraft(api);
    expect(countField()).toHaveValue('100.000');
    expect(screen.queryByRole('region', { name: 'Discrepancies' })).toBeNull();
    expect(screen.queryByText('box.jpg')).toBeNull();

    fireEvent.click(pageButton('Save draft'));

    await screen.findByText(/^Saved /);
    expect(api.saves.at(-1)).toMatchObject({
      goodsReceiptId: null,
      expectedVersion: null,
      photoFileIds: [],
      note: null,
      lines: [{ lineId: null, countedQuantity: { value: '100.000' }, discrepancies: [] }],
    });
  });

  it('#2491 TC1 opens the review of the new goods receipt and confirms it', async () => {
    const { api } = await openSaved();
    await discard('Wrong delivery');
    await screen.findByText('Not saved yet');

    fireEvent.click(pageButton('Review & confirm GRN'));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));

    expect(await screen.findByText(/^Confirmed as GRN-/)).toBeInTheDocument();
    expect(api.saves).toHaveLength(2);
  });

  it('#2491 TC3 saves a new goods receipt after a discard whose answer was lost', async () => {
    const { api } = await openSaved();
    api.lostWith = networkDropped;
    api.storesLost = true;
    await discard('Wrong delivery');
    await screen.findByText('Not saved yet');

    fireEvent.click(pageButton('Save draft'));

    expect(await screen.findByText(/^Saved /)).toBeInTheDocument();
    expect(api.saves.at(-1)).toMatchObject({ goodsReceiptId: null });
  });

  it('#2491 moves the focus to the heading, because the pressed button is gone', async () => {
    await openSaved();

    await discard('Wrong delivery');
    await screen.findByText('Not saved yet');

    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('#2491 keeps what is typed when a second answer to the same discard comes late', async () => {
    const { api } = await openSaved();
    let loseAnswer: (error: Error) => void = () => undefined;
    const lateAnswer = new Promise<never>((_resolve, reject) => {
      loseAnswer = reject;
    });
    const store = api.discardGoodsReceiptDraft.bind(api);
    const send = vi.spyOn(api, 'discardGoodsReceiptDraft').mockImplementationOnce(store);
    send.mockReturnValueOnce(lateAnswer);
    fireEvent.click(pageButton('Discard'));
    const dialog = within(await screen.findByRole('dialog', { name: 'Discard this draft?' }));
    fireEvent.change(dialog.getByLabelText(/^Reason/), { target: { value: 'Wrong delivery' } });
    const confirm = dialog.getByRole('button', { name: 'Discard' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await screen.findByText('Not saved yet');
    fireEvent.change(countField(), { target: { value: '97.000' } });
    const reads = vi.spyOn(api, 'goodsReceipt');

    loseAnswer(networkDropped);

    await waitFor(() => {
      expect(reads).toHaveBeenCalledOnce();
    });
    await act(async () => {
      await reads.mock.results[0]?.value;
    });
    expect(countField()).toHaveValue('97.000');
  });

  it('#2491 can load the delivery again when that fails after the discard', async () => {
    const { api } = await openSaved();
    api.failsLoads = true;
    await discard('Wrong delivery');
    await screen.findByText('The expected receipt could not be loaded.');
    api.failsLoads = false;

    fireEvent.click(pageButton('Try again'));

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
  });

  it('#2491 leaves the review when the address of the page holds it', async () => {
    const api = new UnsteadyDiscardApi({ currentUserId: receivingSamplePeople.counter.id });
    render(<PageWithAddress api={api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Review & confirm GRN' }));
    await screen.findByRole('button', { name: 'Confirm GRN' });
    expect(screen.getByText('Address: review')).toBeInTheDocument();

    await discard('Wrong delivery');

    expect(await screen.findByText('Not saved yet')).toBeInTheDocument();
    expect(screen.getByText('Address: work')).toBeInTheDocument();
    expect(pageButton('Review & confirm GRN')).toBeEnabled();
  });
});
