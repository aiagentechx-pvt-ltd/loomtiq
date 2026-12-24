import { cleanup, render, waitFor } from '@testing-library/react';
import type { StockSummary } from '@loomtiq/contracts';
import {
  MemoryInventoryReadApi,
  StockByStateCard,
  type StockByStateRead,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

class UnreachableLabels extends MemoryInventoryReadApi {
  override stockStateLabels(): Promise<never> {
    return Promise.reject(new Error('The labels did not load.'));
  }
}

/** Metres and pieces that are available, and metres that are blocked. */
class StockInTwoStates extends MemoryInventoryReadApi {
  override stockSummary(): Promise<StockSummary> {
    return Promise.resolve({
      rows: [
        { stateKey: 'blocked', quantity: { value: '3.75', unit: 'MTR' }, stockLineCount: 1 },
        { stateKey: 'available', quantity: { value: '1.25', unit: 'MTR' }, stockLineCount: 1 },
        { stateKey: 'available', quantity: { value: '1200', unit: 'PCS' }, stockLineCount: 2 },
      ],
    });
  }
}

describe('stock by state card', () => {
  afterEach(cleanup);

  function readsToldBy(api: MemoryInventoryReadApi): StockByStateRead[] {
    const reads: StockByStateRead[] = [];
    const remember = (read: StockByStateRead) => {
      reads.push(read);
    };
    render(
      <UiKitProvider timeZone="UTC">
        <StockByStateCard api={api} onOpenState={() => undefined} onRead={remember} />
      </UiKitProvider>,
    );
    return reads;
  }

  it('#1285 tells the page that it loads, then each state it shows with its quantities', async () => {
    const reads = readsToldBy(new StockInTwoStates());

    await waitFor(() => {
      expect(reads.at(-1)?.kind).toBe('ready');
    });
    expect(reads[0]).toEqual({ kind: 'loading' });
    expect(reads.at(-1)).toMatchObject({
      value: [
        {
          label: 'Available',
          quantities: [
            { value: '1.25', unit: 'MTR' },
            { value: '1200', unit: 'PCS' },
          ],
        },
        { label: 'Blocked', quantities: [{ value: '3.75', unit: 'MTR' }] },
      ],
    });
  });

  it('#1285 tells the page that it failed when only the names of the states did not load', async () => {
    const reads = readsToldBy(new UnreachableLabels());

    await waitFor(() => {
      expect(reads.at(-1)).toEqual({ kind: 'failed' });
    });
  });
});
