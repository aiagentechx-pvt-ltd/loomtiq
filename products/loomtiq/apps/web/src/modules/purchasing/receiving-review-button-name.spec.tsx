import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

/**
 * Another text for the button, in another order of its parts. It has a file of its own, because the
 * mock holds for every test in the file.
 */
vi.mock('@loomtiq/i18n', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/i18n')>();
  const translate: typeof original.translate = (key, values) =>
    key === 'purchasing.review.decisions.addFor'
      ? original.formatMessage('{issue} on {line}: record', values)
      : original.translate(key, values);
  return { ...original, translate };
});

afterEach(cleanup);

describe('the button that adds a discrepancy from the review', () => {
  it('#2359 TC4 #2364 TC4 has the name that the catalogue gives it', async () => {
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <ReceivingScreen
          api={new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id })}
          expectedReceiptId={receivingSampleIds.expectedReceipt}
          defaultLocationId={receivingSampleIds.location}
          locations={receivingSampleLocations}
          reasonOptions={receivingSampleReasons}
          canApprove={false}
          onConfirmed={vi.fn()}
        />
      </UiKitProvider>,
    );
    fireEvent.change(await screen.findByLabelText(/^Counted/), { target: { value: '96.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));

    expect(
      await screen.findByRole('button', { name: /^Count short on .*ITEM-001.*: record$/ }),
    ).toBeInTheDocument();
  });
});
