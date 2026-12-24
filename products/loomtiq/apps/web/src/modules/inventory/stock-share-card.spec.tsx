import { cleanup, render, waitFor } from '@testing-library/react';
import type { StockSummary } from '@loomtiq/contracts';
import { MemoryInventoryReadApi, StockShareCard, type StockShareRead } from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

class UnreachableLabels extends MemoryInventoryReadApi {
  override stockStateLabels(): Promise<never> {
    return Promise.reject(new Error('The labels did not load.'));
  }
}

/** Three stock lines that are available, in two units, and one that is blocked. */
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

const ignore = () => undefined;

describe('stock share card', () => {
  afterEach(cleanup);

  function readsToldBy(api: MemoryInventoryReadApi): StockShareRead[] {
    const reads: StockShareRead[] = [];
    const remember = (read: StockShareRead) => {
      reads.push(read);
    };
    render(
      <UiKitProvider timeZone="UTC">
        <StockShareCard api={api} onOpenState={ignore} onRetry={ignore} onRead={remember} />
      </UiKitProvider>,
    );
    return reads;
  }

  it('#1285 tells the page that it loads, then each state it shows with its share', async () => {
    const reads = readsToldBy(new StockInTwoStates());

    await waitFor(() => {
      expect(reads.at(-1)?.kind).toBe('ready');
    });
    expect(reads[0]).toEqual({ kind: 'loading' });
    expect(reads.at(-1)).toMatchObject({
      value: [
        { label: 'Available', shownPercent: '75' },
        { label: 'Blocked', shownPercent: '25' },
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
