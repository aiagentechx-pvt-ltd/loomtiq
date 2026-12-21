// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { MovementQuery, MovementView } from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import { movementSampleIds } from './inventory-sample';
import { useMovement } from './use-movement';

/** The sample store, with the second page of lines refusing while `isNextPageDown`. */
class FlakyNextPageApi extends MemoryInventoryReadApi {
  isNextPageDown = true;

  override movement(movementId: string, query: MovementQuery): Promise<MovementView | null> {
    if (query.pageToken !== undefined && this.isNextPageDown) {
      return Promise.reject(new Error('down'));
    }
    return super.movement(movementId, query);
  }
}

function readyState(result: { current: ReturnType<typeof useMovement> }) {
  const { state } = result.current;
  if (state.kind !== 'ready') {
    throw new Error(`The movement is ${state.kind}, not ready.`);
  }
  return state;
}

describe('useMovement', () => {
  it('#705 TC1 keeps the header and the lines when Load more fails, and Try again loads page 2', async () => {
    const api = new FlakyNextPageApi();
    const { result } = renderHook(() => useMovement(api, movementSampleIds.large));
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));
    const firstPage = readyState(result);
    expect(firstPage.nextPageToken).not.toBeNull();

    act(() => {
      result.current.loadMore();
    });
    await waitFor(() => expect(readyState(result).hasLoadMoreFailed).toBe(true));
    const afterFailure = readyState(result);
    expect(afterFailure.movement).toEqual(firstPage.movement);
    expect(afterFailure.lines).toEqual(firstPage.lines);
    expect(afterFailure.nextPageToken).toBe(firstPage.nextPageToken);
    expect(afterFailure.isLoadingMore).toBe(false);

    api.isNextPageDown = false;
    act(() => {
      result.current.loadMore();
    });
    await waitFor(() =>
      expect(readyState(result).lines.length).toBeGreaterThan(firstPage.lines.length),
    );
    expect(readyState(result).hasLoadMoreFailed).toBe(false);
  });

  it('#705 TC2 is failed when the first read fails', async () => {
    const api = new FlakyNextPageApi();
    api.movement = () => Promise.reject(new Error('down'));
    const { result } = renderHook(() => useMovement(api, movementSampleIds.large));
    await waitFor(() => expect(result.current.state.kind).toBe('failed'));
  });

  it('#705 TC3 drops a next page that arrives after a reload', async () => {
    const api = new FlakyNextPageApi();
    api.isNextPageDown = false;
    const { result } = renderHook(() => useMovement(api, movementSampleIds.large));
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));
    const firstPage = readyState(result);

    let releaseNextPage: () => void = () => undefined;
    const nextPageAsked = new Promise<void>((resolve) => {
      releaseNextPage = resolve;
    });
    const sampleMovement = api.movement.bind(api);
    api.movement = async (movementId, query) => {
      if (query.pageToken !== undefined) {
        await nextPageAsked;
      }
      return sampleMovement(movementId, query);
    };
    act(() => {
      result.current.loadMore();
    });
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.state.kind).toBe('ready'));
    releaseNextPage();
    // The reply lands a few promise steps after its release, so a full turn of the event loop passes first.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
    expect(readyState(result).lines).toEqual(firstPage.lines);
  });
});
