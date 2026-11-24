import type * as contracts from '@loomtiq/contracts';
import { clearTabYear } from './tab-year';

/**
 * The request header that carries the tab's branch. The value is the contract's
 * `BRANCH_HEADER`; the type ties the two together without loading the contracts (and zod) here.
 */
export const BRANCH_HEADER: typeof contracts.BRANCH_HEADER = 'X-Loomtiq-Branch';

const KEY = 'loomtiq.tab.branch';

/** The browser tab keeps its own branch: `sessionStorage` is per tab, so two tabs never share one. */
function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readTabBranch(storage: Storage | null = tabStorage()): string | null {
  try {
    const value = storage?.getItem(KEY);
    return value ? value : null;
  } catch {
    return null;
  }
}

export function writeTabBranch(branchId: string, storage: Storage | null = tabStorage()): void {
  try {
    storage?.setItem(KEY, branchId);
  } catch {
    // Without storage the tab still works on the default branch.
  }
}

/** The tab's year goes with its branch: it belongs to the branch's company. */
export function clearTabBranch(storage: Storage | null = tabStorage()): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
  clearTabYear(storage);
}

function sameOrigin(input: RequestInfo | URL): boolean {
  const url = input instanceof Request ? input.url : String(input);
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/**
 * `fetch` that adds the tab's branch to every request on the app's own origin. A header the caller
 * set itself is kept, and nothing is added for another origin (a storage upload, for one).
 */
export function withTabBranch(base: typeof fetch, storage?: Storage | null): typeof fetch {
  return (input, init) => {
    const branchId = readTabBranch(storage === undefined ? tabStorage() : storage);
    if (!branchId || !sameOrigin(input)) {
      return base(input, init);
    }
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    if (!headers.has(BRANCH_HEADER)) {
      headers.set(BRANCH_HEADER, branchId);
    }
    return base(input, { ...init, headers });
  };
}
