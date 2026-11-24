const KEY = 'lq.signed-out';

/** Remember, for this tab only, that the user chose to sign out. */
export function markSignedOut(storage: Pick<Storage, 'setItem'> | null = safeSession()): void {
  try {
    storage?.setItem(KEY, '1');
  } catch {
    // Storage can be blocked. The page then shows no notice, which is harmless.
  }
}

/** Read and clear the flag, so the notice shows once. */
export function takeSignedOut(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null = safeSession(),
): boolean {
  try {
    const value = storage?.getItem(KEY) ?? null;
    storage?.removeItem(KEY);
    return value === '1';
  } catch {
    return false;
  }
}

function safeSession(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}
