// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { InboundSummary } from '@loomtiq/contracts';
import { MemoryPurchasingReadApi } from './memory-purchasing-read-api';
import { useInboundSummary } from './use-inbound-summary';

async function sampleSummary(): Promise<InboundSummary> {
  return new MemoryPurchasingReadApi().inboundSummary();
}

describe('useInboundSummary', () => {
  it('#748 TC5 loads the summary once and is ready', async () => {
    const api = new MemoryPurchasingReadApi();
    const expected = await sampleSummary();

    const { result } = renderHook(() => useInboundSummary(api));
    expect(result.current.state.kind).toBe('loading');

    await waitFor(() => {
      expect(result.current.state).toEqual({ kind: 'ready', value: expected });
    });
  });

  it('#748 TC5 keeps the old counts while a refresh loads, then shows the new ones', async () => {
    const api = new MemoryPurchasingReadApi();
    const first = await sampleSummary();
    const next: InboundSummary = { ...first, activeTotal: first.activeTotal + 1 };
    const { result } = renderHook(() => useInboundSummary(api));
    await waitFor(() => {
      expect(result.current.state.kind).toBe('ready');
    });

    let resolveNext: (value: InboundSummary) => void = () => undefined;
    api.inboundSummary = () =>
      new Promise<InboundSummary>((resolve) => {
        resolveNext = resolve;
      });
    act(() => {
      result.current.refresh();
    });

    expect(result.current.state).toEqual({ kind: 'ready', value: first });
    await act(async () => {
      resolveNext(next);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(result.current.state).toEqual({ kind: 'ready', value: next });
    });
  });

  it('#748 TC7 is failed when the summary cannot be loaded', async () => {
    const api = new MemoryPurchasingReadApi();
    api.inboundSummary = () => Promise.reject(new Error('The service is down.'));

    const { result } = renderHook(() => useInboundSummary(api));

    await waitFor(() => {
      expect(result.current.state).toEqual({ kind: 'failed' });
    });
  });
});
