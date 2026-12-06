import { cleanup, render, screen } from '@testing-library/react';
import { Component, createElement, Suspense, type ComponentType, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPreloadErrorReload, lazyWithReload, reloadSeam } from './lazy-reload';

const KEY = 'loomtiq.chunk.reloaded-at';
const NOW = 1_000_000;
const WINDOW_MS = 30_000;
const SETTLE_MS = 30;
const MISSING_FILE_MESSAGES = [
  'Failed to fetch dynamically imported module: /assets/page-abc.js',
  'error loading dynamically imported module: /assets/page-abc.js',
  'Importing a module script failed.',
  'Unable to preload CSS for /assets/page-abc.css',
];

const reload = vi.fn();
let caught: unknown = null;

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    caught = error;
  }

  override render() {
    return this.state.failed ? 'boundary' : this.props.children;
  }
}

/** Renders the part under Suspense and a boundary that records the error it received. */
function mountPart(importer: () => Promise<{ default: ComponentType }>) {
  const Part = lazyWithReload(importer);
  return render(
    createElement(
      Boundary,
      null,
      createElement(Suspense, { fallback: 'loading' }, createElement(Part)),
    ),
  );
}

function mountFailing(error: unknown) {
  return mountPart(() => Promise.reject(error));
}

/** Time for a failed load to reach the boundary, or to show that it never will. */
const letLoadingFinish = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

beforeEach(() => {
  reload.mockReset();
  reloadSeam.reload = reload;
  reloadSeam.now = () => NOW;
  window.sessionStorage.clear();
  caught = null;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('lazyWithReload', () => {
  it.each(MISSING_FILE_MESSAGES)(
    '#125 TC1 reloads the tab once and keeps the loading fallback for "%s"',
    async (message) => {
      mountFailing(new Error(message));
      await letLoadingFinish();

      expect(reload).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(KEY)).toBe(String(NOW));
      expect(screen.getByText('loading')).toBeTruthy();
      expect(caught).toBeNull();
    },
  );

  it('#125 TC2 gives the same error to the boundary when a reload just happened', async () => {
    window.sessionStorage.setItem(KEY, String(NOW - WINDOW_MS + 1));
    const error = new Error(MISSING_FILE_MESSAGES[0]);

    mountFailing(error);
    await screen.findByText('boundary');

    expect(caught).toBe(error);
    expect(reload).not.toHaveBeenCalled();
  });

  it('#125 TC3 reloads again when the earlier reload is older than the window', async () => {
    window.sessionStorage.setItem(KEY, String(NOW - WINDOW_MS - 1));

    mountFailing(new Error(MISSING_FILE_MESSAGES[0]));
    await letLoadingFinish();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(caught).toBeNull();
  });

  it.each(['getItem', 'setItem'] as const)(
    '#125 TC4 never reloads and shows the error when storage %s throws',
    async (method) => {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('storage is blocked');
      });
      const error = new Error(MISSING_FILE_MESSAGES[0]);

      mountFailing(error);
      await screen.findByText('boundary');

      expect(caught).toBe(error);
      expect(reload).not.toHaveBeenCalled();
    },
  );

  it('#125 TC5 passes an error that is not a missing file through without reloading', async () => {
    const error = new Error('page module threw while it ran');

    mountFailing(error);
    await screen.findByText('boundary');

    expect(caught).toBe(error);
    expect(reload).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('#125 TC8 renders the part and writes nothing to storage when it loads', async () => {
    mountPart(() => Promise.resolve({ default: () => 'the part' }));

    await screen.findByText('the part');

    expect(window.sessionStorage.length).toBe(0);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('installPreloadErrorReload', () => {
  let remove: () => void;

  beforeEach(() => {
    remove = installPreloadErrorReload();
  });

  afterEach(() => {
    remove();
  });

  function firePreloadError(): Event {
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    return event;
  }

  it('#125 TC6 prevents the default and reloads on the first event only', () => {
    const first = firePreloadError();
    const second = firePreloadError();

    expect(first.defaultPrevented).toBe(true);
    expect(second.defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('#125 TC7 keeps one listener after a second install and removes it on request', () => {
    const removeAgain = installPreloadErrorReload();
    firePreloadError();
    expect(reload).toHaveBeenCalledTimes(1);

    removeAgain();
    window.sessionStorage.clear();
    firePreloadError();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
