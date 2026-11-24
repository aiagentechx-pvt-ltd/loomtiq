import { QueryClient } from '@tanstack/react-query';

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
