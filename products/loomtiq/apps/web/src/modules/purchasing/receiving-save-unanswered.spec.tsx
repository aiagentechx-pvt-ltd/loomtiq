import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SaveGoodsReceiptDraftInput } from '@loomtiq/contracts';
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

const networkDropped = new Error('The network dropped.');
const NOT_KNOWN = /^The server did not answer, so it is not known whether the draft is saved/;
const SAVED_UNREAD = /^The draft is saved, but it could not be read again/;

const screenProps = {
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
  onConfirmed: vi.fn(),
};

/** Stores each save, and can lose its answer or fail the reads after it. */
class UnsteadySaveApi extends MemoryPurchasingApi {
  readonly saves: SaveGoodsReceiptDraftInput[] = [];
  lostWith: Error | null = null;
  failsReads = false;
  /** The server answers a repeated command from its receipt, which the memory api does not do for a save. */
  private readonly answers = new Map<
    string,
    Awaited<ReturnType<MemoryPurchasingApi['saveGoodsReceiptDraft']>>
  >();

  override async saveGoodsReceiptDraft(command: SaveGoodsReceiptDraftInput) {
    this.saves.push(command);
    const answer =
      this.answers.get(command.commandId) ?? (await super.saveGoodsReceiptDraft(command));
    this.answers.set(command.commandId, answer);
    if (this.lostWith === null) return answer;
    const error = this.lostWith;
    this.lostWith = null;
    throw error;
  }

  override async goodsReceipt(goodsReceiptId: string) {
    if (this.failsReads) throw networkDropped;
    return super.goodsReceipt(goodsReceiptId);
  }
}

const countField = () => screen.getByRole('textbox', { name: 'Counted, line 1, ITEM-001' });
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};

/** Opens the receiving page and counts 99 of the 100 expected. */
async function openCounted() {
  const api = new UnsteadySaveApi({ currentUserId: receivingSamplePeople.counter.id });
  const { container } = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen api={api} {...screenProps} />
    </UiKitProvider>,
  );
  await screen.findByRole('button', { name: 'Save draft' });
  fireEvent.change(countField(), { target: { value: '99.000' } });
  return { api, container };
}

describe('a draft save on the receiving page without an answer', () => {
  it.each(['Save draft', 'Review & confirm GRN'])(
    '#2481 TC1 TC2 %s keeps the count and sends the same save again',
    async (button) => {
      const { api } = await openCounted();
      api.lostWith = networkDropped;
      press(button);
      expect(await screen.findByText(NOT_KNOWN)).toBeInTheDocument();
      expect(countField()).toHaveValue('99.000');
      expect(screen.queryByText(/^Saved /)).toBeNull();

      press(button);

      await waitFor(() => {
        expect(api.saves).toHaveLength(2);
      });
      expect(api.saves[1]).toEqual(api.saves[0]);
      await waitFor(() => {
        expect(screen.queryByText(NOT_KNOWN)).toBeNull();
      });
      expect(await screen.findByText(/^Saved /)).toBeInTheDocument();
    },
  );

  it('#2481 TC1 Confirm GRN says that the save before it is not known, and confirms on the next press', async () => {
    const { api } = await openCounted();
    // All that is expected, so nothing has to be recorded before the confirm.
    fireEvent.change(countField(), { target: { value: '100.000' } });
    press('Review & confirm GRN');
    const note = await screen.findByRole('textbox', { name: /^Note/ });
    fireEvent.change(note, { target: { value: 'Two boxes were wet.' } });
    api.lostWith = networkDropped;
    press('Confirm GRN');
    expect(await screen.findByText(NOT_KNOWN)).toBeInTheDocument();

    press('Confirm GRN');

    expect(await screen.findByText(/^Confirmed as GRN-/)).toBeInTheDocument();
    const [, lost, repeated] = api.saves;
    expect(repeated).toEqual(lost);
  });

  it('#2481 TC2 gives a save after an answered one a new command id', async () => {
    const { api } = await openCounted();
    vi.spyOn(MemoryPurchasingApi.prototype, 'saveGoodsReceiptDraft').mockResolvedValueOnce(
      writeRefusal({ code: 'WRITE-001', message: 'The location is closed.' }),
    );
    press('Save draft');
    await screen.findByText('The location is closed.');

    press('Save draft');

    await screen.findByText(/^Saved /);
    const [refused, saved] = api.saves;
    expect(saved?.commandId).not.toBe(refused?.commandId);
  });

  it('#2481 TC3 says that the draft is saved when it cannot be read again, and changes that same draft next', async () => {
    const { api } = await openCounted();
    api.failsReads = true;
    press('Review & confirm GRN');
    expect(await screen.findByText(SAVED_UNREAD)).toBeInTheDocument();
    expect(countField()).toHaveValue('99.000');
    expect(screen.queryByRole('button', { name: 'Confirm GRN' })).toBeNull();
    api.failsReads = false;
    fireEvent.change(countField(), { target: { value: '100.000' } });

    press('Review & confirm GRN');

    expect(await screen.findByRole('button', { name: 'Confirm GRN' })).toBeEnabled();
    expect(api.saves[1]).toMatchObject({ expectedVersion: 1 });
    expect(api.saves[1]?.goodsReceiptId).not.toBeNull();
  });

  it('#2481 TC3 saves a count that is typed back after a save that could not be read', async () => {
    const { api } = await openCounted();
    press('Save draft');
    await screen.findByText(/^Saved /);
    api.failsReads = true;
    fireEvent.change(countField(), { target: { value: '98.000' } });
    press('Save draft');
    await screen.findByText(SAVED_UNREAD);
    api.failsReads = false;
    fireEvent.change(countField(), { target: { value: '99.000' } });

    press('Review & confirm GRN');

    await screen.findByRole('button', { name: 'Confirm GRN' });
    expect(api.saves).toHaveLength(3);
    expect(api.saves[2]).toMatchObject({ expectedVersion: 2 });
  });

  it('#2481 TC4 gives the reason when an earlier send was saved, and a new command id next', async () => {
    const { api } = await openCounted();
    const reason = 'This command was already used with different data.';
    api.lostWith = new CommandNotJudgedError(409, reason, 'alreadySaved');
    press('Save draft');
    expect(await screen.findByText(reason)).toBeInTheDocument();

    press('Save draft');

    await waitFor(() => {
      expect(api.saves).toHaveLength(2);
    });
    expect(api.saves[1]?.commandId).not.toBe(api.saves[0]?.commandId);
  });

  it('#2481 TC4 gives the reason when the server turned the save away', async () => {
    const { api } = await openCounted();
    const reason = 'You may not save goods receipts.';
    api.lostWith = new CommandNotJudgedError(403, reason);

    press('Save draft');

    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.queryByText(NOT_KNOWN)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('#2481 has no axe violations when it is not known whether the draft is saved', async () => {
    const { api, container } = await openCounted();
    api.lostWith = networkDropped;
    press('Save draft');
    await screen.findByText(NOT_KNOWN);

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });

    expect(violations).toEqual([]);
  });
});
