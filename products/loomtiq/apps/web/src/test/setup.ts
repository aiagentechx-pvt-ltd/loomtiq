import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// The first grid render loads a lazy chunk. One second is too short on a
// cold cache, so findBy* queries wait longer.
configure({ asyncUtilTimeout: 5000 });

// The tab's branch lives in sessionStorage; one test's tab must not carry into the next.
afterEach(() => {
  sessionStorage.clear();
});

// React flushes passive effects in a scheduler task, a setImmediate in Node. The last test's
// unmount can leave one queued; let it run while jsdom is still here, or it reads `window` after
// the file's environment is torn down and fails the run with "window is not defined".
afterAll(async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 0));
});

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverStub;

Element.prototype.scrollIntoView = () => undefined;

HTMLCanvasElement.prototype.getContext = (() => ({
  measureText: () => ({ width: 0 }),
  fillRect() {},
  clearRect() {},
  beginPath() {},
  moveTo() {},
  lineTo() {},
  stroke() {},
  fill() {},
  save() {},
  restore() {},
  setTransform() {},
  canvas: document.createElement('canvas'),
})) as unknown as typeof HTMLCanvasElement.prototype.getContext;

if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    }) as MediaQueryList;
}
