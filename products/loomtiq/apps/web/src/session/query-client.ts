import { QueryClient } from '@tanstack/react-query';

/** The financial years and the working context change rarely: they are kept this long and not refetched on focus. */
export const REFERENCE_DATA_STALE_MS = 60_000;

/**
 * Memory-only server cache.
 * Rows live here or in component state under the keyed outlet.
 * Do not keep them on module scope, localStorage, or sessionStorage.
 * The shell layout is the only localStorage key; the old nav pin is only read.
 * Correlation ids wait until logging lands. Do not send x-correlation-id.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false },
  },
});
