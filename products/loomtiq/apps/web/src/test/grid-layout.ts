import { cleanup } from '@testing-library/react';
import { act } from 'react';

/**
 * jsdom reports 0×0 boxes, so AG Grid virtualises every row away.
 * Give the grid a viewport the screen tests can paint into.
 */
export function stubGridViewport(): void {
  const rect = {
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 640,
    right: 1200,
    width: 1200,
    height: 640,
    toJSON() {
      return {};
    },
  } as DOMRect;
  const emptyRect = { ...rect, bottom: 0, right: 0, width: 0, height: 0 };
  // Buttons get an empty bounding rect: antd draws a click ripple only on a visible one, in a React
  // root that no cleanup reaches. Without transitions the ripple ends five seconds after the click,
  // which can be after the file's window is gone ("window is not defined").
  Element.prototype.getBoundingClientRect = function (this: Element) {
    return this.closest('button') ? emptyRect : rect;
  };
  const sizes: Record<string, number> = {
    offsetHeight: 640,
    offsetWidth: 1200,
    clientHeight: 640,
    clientWidth: 1200,
    scrollHeight: 640,
    scrollWidth: 1200,
  };
  for (const [key, value] of Object.entries(sizes)) {
    Object.defineProperty(HTMLElement.prototype, key, {
      configurable: true,
      get() {
        return value;
      },
    });
  }
}

/**
 * React's scheduler runs work queued outside `act` (a debounced search resolving, for example)
 * on `setImmediate` in Node. A task still queued when the file ends runs after Vitest has torn
 * the jsdom window down and fails with "window is not defined", so let those tasks run first.
 */
async function drainScheduler(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/**
 * Lets work that timers start after the last test run out before Vitest tears jsdom down: a dialog's
 * closing animation steps on `requestAnimationFrame`, which jsdom runs on timers, and each step can
 * queue React work. For an `afterAll`, so it costs one wait per file, not one per test.
 */
export async function settleFile(waitMs = 1000): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  });
  await drainScheduler();
}

/** AG Grid queues a timer. Let it run before Vitest tears the jsdom window down. */
export async function settleGrid(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await drainScheduler();
  });
  cleanup();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await drainScheduler();
}
