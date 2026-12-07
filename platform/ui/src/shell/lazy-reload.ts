import { lazy } from 'react';

const RELOADED_AT_KEY = 'loomtiq.chunk.reloaded-at';
/** A second missing file this soon after a reload is a real fault, not a stale tab. */
const RELOAD_GUARD_WINDOW_MS = 30_000;

const CHROME_AND_EDGE_MESSAGE = 'Failed to fetch dynamically imported module';
const FIREFOX_MESSAGE = 'error loading dynamically imported module';
const SAFARI_MESSAGE = 'Importing a module script failed';
const VITE_CSS_MESSAGE = 'Unable to preload CSS for';
const MISSING_FILE_MESSAGES = [
  CHROME_AND_EDGE_MESSAGE,
  FIREFOX_MESSAGE,
  SAFARI_MESSAGE,
  VITE_CSS_MESSAGE,
];

/** Module defaults that a test replaces, so the spec never stubs `window.location`. */
export const reloadSeam = {
  reload: (): void => window.location.reload(),
  now: (): number => Date.now(),
};

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function isMissingFile(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return MISSING_FILE_MESSAGES.some((message) => error.message.includes(message));
}

/** True when this call reloaded the tab. False when a reload is not allowed or not possible. */
function reloadOnce(): boolean {
  try {
    const storage = tabStorage();
    if (!storage) return false;
    const reloadedAt = Number(storage.getItem(RELOADED_AT_KEY));
    const now = reloadSeam.now();
    if (reloadedAt > 0 && now - reloadedAt < RELOAD_GUARD_WINDOW_MS) return false;
    storage.setItem(RELOADED_AT_KEY, String(now));
  } catch {
    // Without storage there is no way to stop a second reload, so none happens.
    return false;
  }
  reloadSeam.reload();
  return true;
}

/**
 * Same as React's `lazy`. When the file of the part is gone after a deploy, the tab reloads once
 * and the part keeps its loading fallback. Any other failure, or a second one, reaches the nearest
 * error boundary. Do not use it for a dialog or panel over a page: the reload would discard the page.
 */
export const lazyWithReload: typeof lazy = (importer) =>
  lazy(() =>
    importer().catch((error: unknown) => {
      if (isMissingFile(error) && reloadOnce()) return new Promise<never>(() => undefined);
      throw error;
    }),
  );

function onPreloadError(event: Event): void {
  if (reloadOnce()) event.preventDefault();
}

/** Applies the same guard to Vite's `vite:preloadError`. Returns a function that removes it. */
export function installPreloadErrorReload(): () => void {
  window.removeEventListener('vite:preloadError', onPreloadError);
  window.addEventListener('vite:preloadError', onPreloadError);
  return () => window.removeEventListener('vite:preloadError', onPreloadError);
}
