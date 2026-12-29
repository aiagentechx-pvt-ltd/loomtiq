import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
const REMOVE_EXCESS = 'Remove Excess · 3 PCS · Return, line 1, ITEM-001';

function receivingPage(api: MemoryPurchasingApi, view?: 'work' | 'review') {
  return (
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
        view={view}
      />
    </UiKitProvider>
  );
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

/** Opens the select named `selectName` and picks the option titled `optionLabel`. */
async function choose(selectName: string, optionLabel: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const option = (await screen.findAllByTitle(optionLabel)).at(-1);
  if (option === undefined) throw new Error(`Nothing is titled ${optionLabel}.`);
  fireEvent.click(option);
}

/** Records a discrepancy of `quantity`, sent back, with a photo when one is given. */
async function addReturned(kind: 'Excess' | 'Damaged', quantity: string, photo?: File) {
  fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
  await choose('Kind', kind);
  fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: quantity } });
  await choose('Disposition', 'Return');
  if (photo) {
    fireEvent.change(screen.getByLabelText('Discrepancy photos'), { target: { files: [photo] } });
    await screen.findByText(photo.name);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await screen.findByRole('button', { name: new RegExp(`^Remove ${kind}`) });
}

/** Counts 103 of the 100 expected, with 3 sent back as excess. */
async function countWithExcess(photo?: File) {
  fireEvent.change(await screen.findByRole('textbox', { name: COUNTED }), {
    target: { value: '103.000' },
  });
  await addReturned('Excess', '3', photo);
}

async function askToRemove() {
  fireEvent.click(await screen.findByRole('button', { name: REMOVE_EXCESS }));
  return screen.findByRole('dialog', { name: 'Remove this discrepancy?' });
}

function answer(dialog: HTMLElement, name: 'Remove discrepancy' | 'Cancel') {
  fireEvent.click(within(dialog).getByRole('button', { name }));
}

/** jsdom has no animations, so the dialog's leave motion ends only when told to. */
async function finishClosing(dialog: HTMLElement) {
  const mask = dialog.parentElement?.previousElementSibling;
  await waitFor(() => {
    for (const element of [dialog, mask]) {
      if (!element) continue;
      fireEvent.animationEnd(element);
      fireEvent.transitionEnd(element);
    }
    expect(dialog).not.toBeVisible();
  });
}

async function saveDraft(api: MemoryPurchasingApi) {
  const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(save).toHaveResolved());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
  save.mockRestore();
}

describe('removing a discrepancy on the receiving page', () => {
  it('#2373 TC1 asks first, then removes it', async () => {
    render(receivingPage(newApi()));
    await countWithExcess();

    const question = await askToRemove();
    expect(
      within(question).getByText(/^Excess · 3 PCS · Return, on line 1, ITEM-001/),
    ).toBeInTheDocument();
    answer(question, 'Remove discrepancy');

    expect(screen.queryByRole('region', { name: 'Discrepancies' })).toBeNull();
  });

  it('#2373 TC5 works with the keyboard and puts the focus on the actions of the line', async () => {
    render(receivingPage(newApi()));
    await countWithExcess();

    screen.getByRole('button', { name: REMOVE_EXCESS }).focus();
    await userEvent.keyboard('{Enter}');
    const question = await screen.findByRole('dialog', { name: 'Remove this discrepancy?' });
    within(question).getByRole('button', { name: 'Remove discrepancy' }).focus();
    await userEvent.keyboard('{Enter}');
    await finishClosing(question);

    expect(screen.getByRole('group', { name: 'line 1, ITEM-001' })).toHaveFocus();
  });

  it('#2373 TC2 removes one discrepancy when the answer is given twice', async () => {
    render(receivingPage(newApi()));
    await countWithExcess();
    await addReturned('Damaged', '1');

    const question = await askToRemove();
    answer(question, 'Remove discrepancy');
    answer(question, 'Remove discrepancy');

    expect(screen.queryByRole('button', { name: REMOVE_EXCESS })).toBeNull();
    expect(screen.getByRole('button', { name: /^Remove Damaged/ })).toBeInTheDocument();
  });

  it('#2373 TC3 keeps the photos of a removed discrepancy with the goods receipt', async () => {
    const api = newApi();
    render(receivingPage(api));
    await countWithExcess(new File(['x'], 'box.jpg', { type: 'image/jpeg' }));
    await saveDraft(api);

    const question = await askToRemove();
    expect(
      within(question).getByText('Its photos stay with the photos of the goods receipt.'),
    ).toBeInTheDocument();
    answer(question, 'Remove discrepancy');
    await saveDraft(api);

    expect(await screen.findByRole('link', { name: 'Photo 1' })).toBeInTheDocument();
  });

  it('#2373 TC4 lets nothing be removed while the draft is being saved', async () => {
    const api = newApi();
    render(receivingPage(api));
    await countWithExcess();
    vi.spyOn(api, 'saveGoodsReceiptDraft').mockReturnValue(new Promise(() => undefined));

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(screen.getByRole('button', { name: REMOVE_EXCESS })).toBeDisabled();
  });

  it('#2373 TC1 keeps the discrepancy when the clerk cancels', async () => {
    render(receivingPage(newApi()));
    await countWithExcess();

    answer(await askToRemove(), 'Cancel');

    expect(screen.getByRole('button', { name: REMOVE_EXCESS })).toBeInTheDocument();
  });

  it('#2373 TC3 does not come back once the draft is saved and opened again', async () => {
    const api = newApi();
    const { unmount } = render(receivingPage(api));
    await countWithExcess();
    await saveDraft(api);
    answer(await askToRemove(), 'Remove discrepancy');
    await saveDraft(api);
    unmount();

    render(receivingPage(api));

    expect(await screen.findByRole('textbox', { name: COUNTED })).toHaveValue('103.000');
    expect(screen.queryByRole('region', { name: 'Discrepancies' })).toBeNull();
  });

  it('#2373 TC4 lets nothing be removed once the goods receipt is confirmed', async () => {
    const api = newApi();
    const { rerender } = render(receivingPage(api, 'work'));
    await countWithExcess();
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    await waitFor(() => rerender(receivingPage(api, 'review')));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    await screen.findByText(/^Confirmed as /);

    rerender(receivingPage(api, 'work'));

    expect(await screen.findByRole('button', { name: REMOVE_EXCESS })).toBeDisabled();
  });

  it('#2373 TC5 has no axe violations with a discrepancy to remove', async () => {
    const { container } = render(receivingPage(newApi()));
    await countWithExcess();

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });

    expect(violations).toEqual([]);
  });
});
