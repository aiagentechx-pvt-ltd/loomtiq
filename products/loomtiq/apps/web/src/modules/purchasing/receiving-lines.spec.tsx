import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purchasingMessages } from '@loomtiq/contracts';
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

const screenProps = {
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
  onConfirmed: vi.fn(),
};

function renderReceiving(api: MemoryPurchasingApi, colorScheme: 'light' | 'dark' = 'light') {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <ReceivingScreen api={api} {...screenProps} />
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

async function waitForLines() {
  return within(await screen.findByRole('table', { name: 'Lines' }));
}

function countedInput() {
  return screen.getByRole('textbox', { name: 'Counted, line 1, ITEM-001' });
}

/** Opens the select named `selectName` and picks the option titled `optionLabel`. */
async function choose(selectName: string, optionLabel: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: selectName }));
  const titled = await screen.findAllByTitle(optionLabel);
  const last = titled[titled.length - 1];
  if (last === undefined) throw new Error(`Nothing is titled ${optionLabel}.`);
  fireEvent.click(last);
}

/** Fills the discrepancy form from the line's button; the kind stays Short unless one is given. */
async function addDiscrepancy(entry: { kind?: string; quantity: string; disposition: string }) {
  fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
  if (entry.kind !== undefined) await choose('Kind', entry.kind);
  fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: entry.quantity } });
  await choose('Disposition', entry.disposition);
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
}

/** The meter's fill is the first span inside the labelled image. */
function meterFillWidth(): string {
  const meter = screen.getByRole('img', { name: /^line 1, ITEM-001: .* counted of / });
  const fill = meter.firstElementChild;
  if (!(fill instanceof HTMLElement)) throw new Error('The progress meter has no fill.');
  return fill.style.width;
}

describe('receiving lines table', () => {
  it('RCV-U6 TC1 shows the PO line, item, variant and expected with the open quantity, and edits the count', async () => {
    renderReceiving(newApi());
    const table = await waitForLines();

    const headers = table.getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toEqual([
      'PO line',
      'Item',
      'Variant',
      'Lot',
      'Expected',
      'Counted',
      'Location',
      'Difference',
      'Progress',
    ]);
    const firstRow = table.getAllByRole('row')[1];
    if (!firstRow) throw new Error('The lines table has no row.');
    const row = within(firstRow);
    expect(row.getByText('PO-0001')).toBeInTheDocument();
    expect(row.getByText('ITEM-001')).toBeInTheDocument();
    expect(row.getByText(/Open on PO: 100 PCS/)).toBeInTheDocument();

    fireEvent.change(countedInput(), { target: { value: '96.500' } });
    expect(countedInput()).toHaveValue('96.500');
    expect(row.getByText('3.5 PCS')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Lot, line 1, ITEM-001' })).toHaveValue('LOT-SUP-1');
  });

  it('RCV-U6 TC2 saves the location chosen in the row', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitForLines();

    await choose('Location, line 1, ITEM-001', 'DOCK-02');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(save).toHaveBeenCalled();
    });
    expect(save.mock.calls[0]?.[0].lines.map((line) => line.toLocationId)).toEqual([
      receivingSampleIds.otherLocation,
    ]);
  });

  it('RCV-U6 TC3 shows 96.500 of 100.000 as a short difference of 3.5 PCS', async () => {
    renderReceiving(newApi());
    await waitForLines();

    fireEvent.change(countedInput(), { target: { value: '96.500' } });

    expect(screen.getByText('3.5 PCS')).toBeInTheDocument();
    expect(screen.getByText('Within')).toBeInTheDocument();
  });

  it('RCV-U6 TC4 shows the chips, and progress stops at 100', async () => {
    renderReceiving(newApi());
    await waitForLines();

    fireEvent.change(countedInput(), { target: { value: '50.000' } });
    expect(screen.getByText('Under')).toBeInTheDocument();
    expect(screen.getByText('Needs approval')).toBeInTheDocument();
    expect(meterFillWidth()).toBe('50%');

    fireEvent.change(countedInput(), { target: { value: '120.000' } });
    expect(screen.getByText('Over')).toBeInTheDocument();
    expect(meterFillWidth()).toBe('100%');
  });

  it('RCV-U6 TC5 refuses a bad count and does not save', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitForLines();

    fireEvent.change(countedInput(), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText('Enter a valid counted quantity.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('RCV-U6 TC6 lists a short discrepancy under its row, keeps it after save, and refuses accept for damaged', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitForLines();

    fireEvent.change(countedInput(), { target: { value: '96.500' } });
    await addDiscrepancy({ quantity: '3.500', disposition: 'Claim' });
    const shown = within(screen.getByRole('region', { name: 'Discrepancies' }));
    expect(shown.getByText(/Short · 3.5 PCS · Claim/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(save).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/Short · 3.5 PCS · Claim/)).toBeInTheDocument();

    await addDiscrepancy({ kind: 'Damaged', quantity: '1', disposition: 'Accept' });
    const refusal = await screen.findByText(purchasingMessages.unpostedCannotBeAccepted);
    expect(refusal).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('#2318 TC3 puts the actions of a line in a row of their own under it', async () => {
    renderReceiving(newApi());
    await waitForLines();

    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
    const lineRow = countedInput().closest('tr');
    const actions = screen.getByRole('group', { name: 'line 1, ITEM-001' });
    expect(lineRow?.nextElementSibling).toBe(actions.closest('tr'));
    expect(actions).toContainElement(screen.getByRole('button', { name: 'Add discrepancy' }));
    expect(actions).toContainElement(screen.getByRole('button', { name: 'Show declared units' }));
  });

  it('RCV-U6 TC7 shows and hides the declared units under the row', async () => {
    renderReceiving(newApi());
    await waitForLines();
    expect(screen.queryByText(/^Carton 1:/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show declared units' }));
    expect(screen.getByText('Carton 1: 100 PCS')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide declared units' }));
    expect(screen.queryByText(/^Carton 1:/)).toBeNull();
  });

  it.each(['light', 'dark'] as const)(
    'RCV-U6 TC8 names each input with the item code and has no axe violations in the %s scheme',
    async (scheme) => {
      const { container } = renderReceiving(newApi(), scheme);
      await waitForLines();

      expect(screen.getByRole('textbox', { name: 'Lot, line 1, ITEM-001' })).toBeInTheDocument();
      expect(countedInput()).toBeInTheDocument();
      expect(
        screen.getByRole('combobox', { name: 'Location, line 1, ITEM-001' }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Show declared units' }));

      const result = await axe.run(container, { resultTypes: ['violations'] });
      expect(result.violations).toEqual([]);
    },
  );

  it.each([
    { typed: '.5', kind: 'Damaged', disposition: 'Return' },
    { typed: '1,5', kind: 'Damaged', disposition: 'Return' },
    { typed: '05', kind: 'Short', disposition: 'Claim' },
    { typed: '0.00', kind: 'Damaged', disposition: 'Return' },
  ])(
    '#2386 TC6 #2392 TC5 refuses $typed as the quantity of a discrepancy and keeps the counts',
    async ({ typed, kind, disposition }) => {
      renderReceiving(newApi());
      await waitForLines();
      fireEvent.change(countedInput(), { target: { value: '96.500' } });

      await addDiscrepancy({ kind, quantity: typed, disposition });

      expect(screen.getByRole('alert')).toHaveTextContent(
        `"${typed}" is not a quantity. Enter a number above zero, such as 12.5.`,
      );
      expect(screen.queryByRole('region', { name: 'Discrepancies' })).toBeNull();
      expect(screen.getByLabelText('Counted, line 1, ITEM-001')).toHaveValue('96.500');
    },
  );
});
