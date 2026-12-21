// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NO_ACCESS, type TileCountSource } from './inbound-tile-ports';
import { useTileCount } from './use-tile-count';

describe('useTileCount', () => {
  it('#749 TC2 is not connected when the host gives no source', () => {
    const { result } = renderHook(() => useTileCount(undefined));

    expect(result.current).toEqual({ kind: 'not_connected' });
  });

  it('#794 TC1 has no access when the host passes NO_ACCESS', () => {
    const { result } = renderHook(() => useTileCount(NO_ACCESS));

    expect(result.current).toEqual({ kind: 'no_access' });
  });

  it('#749 TC2 is loading, then ready with the count the source gives', async () => {
    const source: TileCountSource = () => Promise.resolve(4);

    const { result } = renderHook(() => useTileCount(source));
    expect(result.current).toEqual({ kind: 'loading' });

    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'ready', count: 4 });
    });
  });

  it('#749 TC3 is failed when the source is refused', async () => {
    const source: TileCountSource = () => Promise.reject(new Error('The gate is down.'));

    const { result } = renderHook(() => useTileCount(source));

    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'failed' });
    });
  });

  it('#749 TC3 is failed when the source throws before it returns a promise', async () => {
    const source: TileCountSource = () => {
      throw new Error('The gate is not configured.');
    };

    const { result } = renderHook(() => useTileCount(source));

    await waitFor(() => {
      expect(result.current).toEqual({ kind: 'failed' });
    });
  });

  it('#749 TC2 asks the source once, not on every render', async () => {
    let calls = 0;
    const { result, rerender } = renderHook(() =>
      useTileCount(() => {
        calls += 1;
        return Promise.resolve(1);
      }),
    );
    await waitFor(() => {
      expect(result.current.kind).toBe('ready');
    });
    rerender();

    expect(calls).toBe(1);
  });
});
