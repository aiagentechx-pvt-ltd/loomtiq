import { useEffect } from 'react';

/**
 * Waiting and held figures refresh on load, after each action, and on this interval while the tab
 * is visible; a hidden tab asks for nothing and refreshes once when it is shown again.
 */
export const WAITING_REFRESH_MS = 60_000;

/** Calls `refresh` on the interval while the tab is visible, and when it is shown again. */
export function useRefreshWhileVisible(refresh: () => void) {
  useEffect(() => {
    const refreshWhileVisible = () => {
      if (document.visibilityState === 'hidden') return;
      refresh();
    };
    const timer = window.setInterval(refreshWhileVisible, WAITING_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshWhileVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhileVisible);
    };
  }, [refresh]);
}
