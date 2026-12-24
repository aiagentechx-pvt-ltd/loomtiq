import { cleanup, render, waitFor } from '@testing-library/react';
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
    const reads = readsToldBy(new MemoryInventoryReadApi());

    await waitFor(() => {
      expect(reads.at(-1)?.kind).toBe('ready');
    });
    expect(reads[0]).toEqual({ kind: 'loading' });
    expect(reads.at(-1)).toEqual({
      kind: 'ready',
      value: expect.arrayContaining([
        expect.objectContaining({ label: 'Available', quantities: expect.any(Array) }),
      ]),
    });
  });

  it('#1285 tells the page that it failed when only the names of the states did not load', async () => {
    const reads = readsToldBy(new UnreachableLabels());

    await waitFor(() => {
      expect(reads.at(-1)).toEqual({ kind: 'failed' });
    });
  });
});
