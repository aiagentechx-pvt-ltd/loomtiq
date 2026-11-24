const KEY = 'loomtiq.tab.year';

/**
 * The year this tab works in, and whether it was open when the tab took it. The year is a filter,
 * not a session value, so it lives per tab beside the branch.
 */
export interface HeldYear {
  id: string;
  open: boolean;
}

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readTabYear(storage: Storage | null = tabStorage()): HeldYear | null {
  try {
    const value = JSON.parse(storage?.getItem(KEY) ?? 'null') as unknown;
    if (
      typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      typeof value.id === 'string' &&
      'open' in value &&
      typeof value.open === 'boolean'
    ) {
      return { id: value.id, open: value.open };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeTabYear(year: HeldYear, storage: Storage | null = tabStorage()): void {
  try {
    storage?.setItem(KEY, JSON.stringify(year));
  } catch {
    // Without storage the tab still works in the current year.
  }
}

export function clearTabYear(storage: Storage | null = tabStorage()): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
