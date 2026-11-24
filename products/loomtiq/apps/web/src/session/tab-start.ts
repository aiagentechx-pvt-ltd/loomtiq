const KEY = 'loomtiq.tab.started';

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Whether this tab has already opened its first screen since sign-in. */
export function tabStarted(storage: Storage | null = tabStorage()): boolean {
  try {
    return storage?.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function markTabStarted(storage: Storage | null = tabStorage()): void {
  try {
    storage?.setItem(KEY, '1');
  } catch {
    // Without storage the start screen may open again on the next visit to My Home.
  }
}

/** At sign-out: the next sign-in in this tab opens the start screen again. */
export function clearTabStarted(storage: Storage | null = tabStorage()): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
