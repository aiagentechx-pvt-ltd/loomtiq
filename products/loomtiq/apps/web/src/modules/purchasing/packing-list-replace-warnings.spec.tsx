import { cleanup, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExpectedReceiptDetail } from '@loomtiq/contracts';
import {
  MemoryPurchasingApi,
  receivingSampleIds,
  receivingSamplePeople,
} from '@loomtiq/purchasing/ui';
import { openReplace, previewLiveDocument } from './packing-list-fixtures';

afterEach(() => {
  cleanup();
});

const ON_SITE =
  'The vehicle for ER-0001 is on site. After the import, the gate must record it again on the new receipt.';
const PASS_ISSUED =
  'The gate pass for ER-0001 will no longer be valid. Issue a new one for the new receipt.';

/** The replace dialog for a receipt the server reads with these facts. */
async function openReplaceWith(
  facts: Pick<ExpectedReceiptDetail, 'vehicleOnSite' | 'gatePassIssued'>,
) {
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  const stored = await api.expectedReceipt(receivingSampleIds.expectedReceipt);
  if (!stored) throw new Error('The sample has no expected receipt.');
  vi.spyOn(api, 'expectedReceipt').mockResolvedValue({ ...stored, ...facts });
  await previewLiveDocument(api);
  return openReplace();
}

describe('what a person is told before a receipt is replaced', () => {
  it('#1195 TC1 says that the vehicle is on site and must be recorded again', async () => {
    const dialog = await openReplaceWith({ vehicleOnSite: true, gatePassIssued: false });

    expect(within(dialog).getByText(ON_SITE)).toBeInTheDocument();
    expect(within(dialog).queryByText(PASS_ISSUED)).not.toBeInTheDocument();
  });

  it('#1195 TC2 says that an issued gate pass will no longer be valid', async () => {
    const dialog = await openReplaceWith({ vehicleOnSite: false, gatePassIssued: true });

    expect(within(dialog).getByText(PASS_ISSUED)).toBeInTheDocument();
    expect(within(dialog).queryByText(ON_SITE)).not.toBeInTheDocument();
  });

  it('#1195 TC3 warns of nothing without a vehicle on site or a gate pass', async () => {
    const dialog = await openReplaceWith({ vehicleOnSite: false, gatePassIssued: false });

    expect(within(dialog).queryByText(ON_SITE)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(PASS_ISSUED)).not.toBeInTheDocument();
  });

  it('#1195 TC1 and TC2 show both warnings together', async () => {
    const dialog = await openReplaceWith({ vehicleOnSite: true, gatePassIssued: true });

    expect(within(dialog).getByText(ON_SITE)).toBeInTheDocument();
    expect(within(dialog).getByText(PASS_ISSUED)).toBeInTheDocument();
  });

  it('#1195 TC1 and TC2 have no axe violations with both warnings', async () => {
    const dialog = await openReplaceWith({ vehicleOnSite: true, gatePassIssued: true });

    const results = await axe.run(dialog, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
