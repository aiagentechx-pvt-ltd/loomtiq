// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReceivedPackages } from '@loomtiq/contracts';
import { describe, expect, it } from 'vitest';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';
import { useReceivedPackages } from './use-received-packages';

/** Counts the reads and takes every weighing, so the spec sees only what the hook asks for. */
class CountingApi extends MemoryPurchasingApi {
  packageReads = 0;
  readonly weighed: string[] = [];

  override receivedPackages(goodsReceiptId: string): Promise<ReceivedPackages | null> {
    this.packageReads += 1;
    const rows = createPurchasingReceivingSample().receivedPackages;
    return Promise.resolve({ goodsReceiptId, rows, reasonsMissing: 0 });
  }

  override recordPackageWeight(
    command: Parameters<MemoryPurchasingApi['recordPackageWeight']>[0],
  ): ReturnType<MemoryPurchasingApi['recordPackageWeight']> {
    this.weighed.push(command.packageId);
    return Promise.resolve({
      ok: true,
      weighing: {
        commandId: command.commandId,
        goodsReceiptId: command.goodsReceiptId,
        packageId: command.packageId,
        weighingId: receivingSampleIds.item,
        result: 'within',
      },
    });
  }
}

const draftId = receivingSampleIds.expectedReceipt;
const noIssues = { stored: [], photoLimit: 5, reread: () => Promise.resolve(true) };

function renderPackages(api: CountingApi, goodsReceiptId: string | null) {
  return renderHook(
    (props: { goodsReceiptId: string | null; confirmed: boolean }) =>
      useReceivedPackages({ api, issues: noIssues, ...props }),
    { initialProps: { goodsReceiptId, confirmed: false } },
  );
}

describe('useReceivedPackages', () => {
  it('RCV-U4 TC2 reads the packages once for a load, and once more after a weighing', async () => {
    const api = new CountingApi({ currentUserId: receivingSamplePeople.counter.id });
    const { result } = renderPackages(api, draftId);
    await waitFor(() => {
      expect(result.current.state.kind).toBe('ready');
    });
    expect(api.packageReads).toBe(1);

    const [row] = result.current.shown;
    if (!row) throw new Error('The sample has no packages.');
    await act(async () => {
      await result.current.weighing.weigh(row, '30.1', null);
    });

    await waitFor(() => {
      expect(api.packageReads).toBe(2);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.packageReads).toBe(2);
    expect(api.weighed).toEqual([row.packageId]);
  });

  it('RCV-U4 TC2 reads nothing until there is a draft', async () => {
    const api = new CountingApi({ currentUserId: receivingSamplePeople.counter.id });
    const { result, rerender } = renderPackages(api, null);

    expect(result.current.state).toEqual({ kind: 'loading' });
    expect(api.packageReads).toBe(0);

    rerender({ goodsReceiptId: draftId, confirmed: false });
    await waitFor(() => {
      expect(result.current.state.kind).toBe('ready');
    });
    expect(api.packageReads).toBe(1);
  });

  it('RCV-U4 TC3 gives the packages, the filters, the scan and the weighing', async () => {
    const api = new CountingApi({ currentUserId: receivingSamplePeople.counter.id });
    const { result } = renderPackages(api, draftId);
    await waitFor(() => {
      expect(result.current.state.kind).toBe('ready');
    });
    const all = result.current.filterCounts.all;

    expect(result.current.shown).toHaveLength(all);
    expect(result.current.filterCounts.not_weighed).toBeGreaterThan(0);

    act(() => {
      result.current.setFilter('not_weighed');
    });
    expect(result.current.filter).toBe('not_weighed');
    expect(result.current.shown).toHaveLength(result.current.filterCounts.not_weighed);

    const [first] = createPurchasingReceivingSample().receivedPackages;
    if (!first) throw new Error('The sample has no packages.');
    act(() => {
      result.current.scan.scan(first.packageCode.toLowerCase());
    });
    expect(result.current.scan.highlightedId).toBe(first.packageId);
    expect(result.current.scan.outcome).toMatchObject({ kind: 'found' });
    expect(result.current.filter).toBe('all');
  });

  it('RCV-U4 TC3 puts focus back on the scan box after a weighing', async () => {
    const api = new CountingApi({ currentUserId: receivingSamplePeople.counter.id });
    const { result } = renderPackages(api, draftId);
    await waitFor(() => {
      expect(result.current.state.kind).toBe('ready');
    });
    const region = document.createElement('div');
    const scanBox = document.createElement('input');
    region.append(scanBox);
    document.body.append(region);
    result.current.scanRegion.current = region;

    const [row] = result.current.shown;
    if (!row) throw new Error('The sample has no packages.');
    await act(async () => {
      await result.current.weighing.weigh(row, '30.1', null);
    });

    await waitFor(() => {
      expect(document.activeElement).toBe(scanBox);
    });
    region.remove();
  });
});
