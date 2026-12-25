import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPurchasingReceivingSample,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

/** The receiving screen of one delivery, and the lot of its line in the newest save. */
function renderReceiving({ trackedByLot }: { trackedByLot: boolean }) {
  const sample = createPurchasingReceivingSample();
  sample.expectedReceipt.lines.forEach((line) => {
    line.trackedByLot = trackedByLot;
  });
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
  render(
    <UiKitProvider timeZone="Asia/Kolkata" colorScheme="light">
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
      />
    </UiKitProvider>,
  );
  return { save, savedLot: () => save.mock.lastCall?.[0].lines[0]?.lot };
}

const lotField = () => screen.findByLabelText('Lot, line 1, ITEM-001');
const manufactureField = () => screen.getByLabelText('Manufacture date');
const expiryField = () => screen.getByLabelText('Expiry date');

const saveDraft = () => userEvent.click(screen.getByRole('button', { name: 'Save draft' }));

describe('the dates of a lot on the receiving screen', () => {
  it('#1555 TC1 a line of an item not tracked by lot asks for no dates', async () => {
    renderReceiving({ trackedByLot: false });

    await lotField();

    expect(screen.queryByLabelText('Manufacture date')).toBeNull();
    expect(screen.queryByLabelText('Expiry date')).toBeNull();
  });

  it('#1555 TC2 a typed manufacture date is saved as typed, and a blank expiry date as null', async () => {
    const { savedLot } = renderReceiving({ trackedByLot: true });
    await lotField();
    expect(
      screen.getByRole('group', { name: 'Dates of the lot, line 1, ITEM-001' }),
    ).toBeInTheDocument();

    await userEvent.type(manufactureField(), '2026-12-20{Enter}');
    await saveDraft();

    await vi.waitFor(() => {
      expect(savedLot()).toEqual({
        code: 'LOT-SUP-1',
        attributes: [],
        manufactureDate: '2026-12-20',
        expiryDate: null,
      });
    });
    expect(manufactureField()).toHaveValue('20 Dec 2026');
  });

  it('#1555 TC2 a lot that expires before it was made is refused at its expiry date', async () => {
    const { save } = renderReceiving({ trackedByLot: true });
    await lotField();
    await userEvent.type(manufactureField(), '2026-12-20{Enter}');
    await userEvent.type(expiryField(), '2026-12-19{Enter}');

    expect(expiryField()).toHaveAccessibleDescription(
      'The expiry date is before the manufacture date.',
    );
    await saveDraft();

    expect(save).not.toHaveBeenCalled();
  });

  it('#1555 TC2 the dates stay when the code of the lot is corrected', async () => {
    const { savedLot } = renderReceiving({ trackedByLot: true });
    await lotField();
    await userEvent.type(manufactureField(), '2026-12-20{Enter}');

    await userEvent.type(await lotField(), 'X');
    await saveDraft();

    await vi.waitFor(() => {
      expect(savedLot()).toMatchObject({ code: 'LOT-SUP-1X', manufactureDate: '2026-12-20' });
    });
  });

  it('#1555 TC2 the dates wait for a lot, and go when its code is removed', async () => {
    renderReceiving({ trackedByLot: true });
    await userEvent.type(await screen.findByLabelText('Manufacture date'), '2026-12-20{Enter}');
    await userEvent.type(expiryField(), '2028-12-20{Enter}');

    await userEvent.clear(await lotField());

    expect(manufactureField()).toBeDisabled();
    expect(manufactureField()).toHaveValue('');
    expect(expiryField()).toHaveValue('');
    expect(screen.getByRole('group', { name: /^Dates of the lot/ })).toHaveAccessibleDescription(
      'Type the lot first, then its dates.',
    );
    await userEvent.type(await lotField(), 'L-9');
    expect(manufactureField()).toBeEnabled();
  });
});
