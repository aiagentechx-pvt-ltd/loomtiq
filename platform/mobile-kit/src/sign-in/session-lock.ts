import type { StoredSession, TokenVault } from './ports';
import { SignInError, SignInErrorCode } from './sign-in-error';

/** One queue for sign-in, access-token, and sign-out, plus one shared refresh. */
export interface SessionLock {
  enqueue<T>(task: () => Promise<T>): Promise<T>;
  shareRefresh(request: () => Promise<string>): Promise<string>;
}

export function createSessionLock(): SessionLock {
  let tail: Promise<void> = Promise.resolve();
  let refreshInFlight: Promise<string> | null = null;

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task, task);
    // A rejected sign-in must not block the next call.
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function shareRefresh(request: () => Promise<string>): Promise<string> {
    if (refreshInFlight) {
      return refreshInFlight;
    }
    const refresh = request().finally(() => {
      if (refreshInFlight === refresh) {
        refreshInFlight = null;
      }
    });
    refreshInFlight = refresh;
    return refresh;
  }

  return { enqueue, shareRefresh };
}

/** Store the rotated session only while this refresh token is still the one in the vault. */
export async function writeIfRefreshHeld(
  vault: TokenVault,
  refreshToken: string,
  session: StoredSession,
): Promise<string> {
  const current = await vault.read();
  if (current?.refreshToken === refreshToken) {
    await vault.write(session);
    return session.accessToken;
  }
  if (!current) {
    throw new SignInError(SignInErrorCode.signedOut, 'signed out');
  }
  return current.accessToken;
}

/** Drop the session only while this refresh token is still the one in the vault. */
export async function clearIfRefreshHeld(vault: TokenVault, refreshToken: string): Promise<void> {
  const current = await vault.read();
  if (current?.refreshToken === refreshToken) {
    await vault.clear();
  }
}
