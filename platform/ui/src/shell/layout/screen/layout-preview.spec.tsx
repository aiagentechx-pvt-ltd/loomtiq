import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../../../provider/ui-provider';
import { chromeSet } from '../../../theme/palette';
import { defaultLayout, mergeLayout, type LayoutConfig } from '../config';
import { LayoutPreview } from './layout-preview';

// The rail-and-screen-list frame these tests were written for: the default until ADR-0015.
const classicLayout = mergeLayout(defaultLayout, {
  nav: 'A',
  rail: 'labels',
  tabs: false,
  topColour: 'ink',
  railColour: 'ink',
  siderWidth: 232,
});

const description = 'Preview of the saved layout';

function renderPreview(
  config: LayoutConfig,
  previewScreen: 'home' | 'list' | 'form' = 'list',
  fitHeight = false,
) {
  return render(
    <UiKitProvider colorScheme="light">
      <main id="main">Real page</main>
      <LayoutPreview
        config={config}
        screen={previewScreen}
        description={description}
        fitHeight={fitHeight}
      />
    </UiKitProvider>,
  );
}

/** A wrapper 2000 wide, whose top edge sits 100px down a window `windowHeight` tall. */
function mockRoom(windowHeight: number) {
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(windowHeight);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 2000,
    top: 100,
  } as DOMRect);
}

const originalObserver = globalThis.ResizeObserver;

// The first render of the kit is slow. Pay for it here, under the hook's timeout, so no test's own
// timeout carries it.
beforeAll(() => {
  renderPreview(classicLayout);
  cleanup();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  globalThis.ResizeObserver = originalObserver;
});

describe('LayoutPreview', () => {
  it('is one image named by the description, and hides its content from assistive technology', () => {
    renderPreview(classicLayout);
    const wrapper = screen.getByRole('img', { name: description });
    for (const role of ['button', 'link', 'navigation', 'main', 'textbox'] as const) {
      expect(within(wrapper).queryByRole(role)).toBeNull();
    }
    const stage = wrapper.firstElementChild as HTMLElement;
    expect(stage).toHaveAttribute('aria-hidden', 'true');
    expect(stage).toHaveAttribute('inert');
    expect(wrapper).not.toHaveAttribute('inert');
  });

  it('leaves the real page with one main landmark and one #main', () => {
    const { container } = renderPreview(classicLayout);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('#main')).toHaveLength(1);
    expect(container.querySelector('.lq-skip')).toBeNull();
  });

  it('draws the dark scheme inside a light page without touching the page', () => {
    const { container } = renderPreview(mergeLayout(defaultLayout, { theme: 'dark' }));
    const frame = container.querySelector('.lq-frame') as HTMLElement;
    expect(frame.closest('.lq-root')).toHaveAttribute('data-color-scheme', 'dark');
    const outer = container.querySelector('.lq-root') as HTMLElement;
    expect(outer).toHaveAttribute('data-color-scheme', 'light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('paints the preview rail and header with the chosen colours', () => {
    const { container } = renderPreview(
      mergeLayout(classicLayout, { railColour: 'cloud', topColour: 'deep' }),
    );
    const rail = within(screen.getByRole('img')).getByRole('navigation', {
      name: 'Modules',
      hidden: true,
    });
    expect(rail.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('cloud', 'light').bg);
    const header = container.querySelector('header.lq-chrome') as HTMLElement;
    expect(header.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('deep', 'light').bg);
  });

  it('#1369 TC8 is marked as a preview, so the rules for a phone leave its logo alone', () => {
    const { container } = renderPreview(classicLayout);
    expect(container.querySelector('.lq-brand')?.closest('.lq-frame')).toHaveAttribute(
      'data-preview',
      'true',
    );
  });

  it('swaps the sample page with the screen', () => {
    const view = renderPreview(classicLayout, 'home');
    expect(screen.getByText('Branch overview')).toBeInTheDocument();
    view.rerender(
      <UiKitProvider colorScheme="light">
        <LayoutPreview config={classicLayout} screen="list" description={description} />
      </UiKitProvider>,
    );
    expect(screen.queryByText('Branch overview')).toBeNull();
    expect(screen.getAllByText('Purchase orders').length).toBeGreaterThan(0);
    view.rerender(
      <UiKitProvider colorScheme="light">
        <LayoutPreview config={classicLayout} screen="form" description={description} />
      </UiKitProvider>,
    );
    expect(screen.getByText('New purchase order')).toBeInTheDocument();
  });

  it('shows the sample on every screen with the amounts as given text', () => {
    renderPreview(classicLayout, 'list');
    expect(screen.getAllByText(/^USD /).length).toBeGreaterThan(0);
  });

  it('draws the stage at 1280 by 800 and degrades to a scale of 1 when it cannot measure', () => {
    renderPreview(classicLayout);
    const wrapper = screen.getByRole('img', { name: description });
    const stage = wrapper.firstElementChild as HTMLElement;
    expect(stage.style.width).toBe('1280px');
    expect(stage.style.height).toBe('800px');
    expect(stage.style.transform).toBe('scale(1)');
    expect(stage.style.transformOrigin).toBe('top left');
    expect(wrapper.style.height).toBe('800px');
  });

  it('draws the tabs bar with the sample screens when the draft has it on', () => {
    const on = renderPreview(mergeLayout(classicLayout, { tabs: true }));
    const bar = within(screen.getByRole('img')).getByRole('navigation', {
      name: 'Open screens',
      hidden: true,
    });
    expect(bar).toHaveTextContent('My Home');
    expect(bar.querySelector('[aria-current="page"]')).toHaveTextContent('Purchase orders');
    on.unmount();
    renderPreview(classicLayout);
    expect(
      within(screen.getByRole('img')).queryByRole('navigation', {
        name: 'Open screens',
        hidden: true,
      }),
    ).toBeNull();
  });

  it('lists My Home first in the rail, with no auto top margin', () => {
    renderPreview(classicLayout);
    const rail = within(screen.getByRole('img')).getByRole('navigation', {
      name: 'Modules',
      hidden: true,
    });
    const items = rail.querySelectorAll('li');
    expect(items[0]).toHaveTextContent('My Home');
    for (const item of items) {
      expect(item.style.marginTop).toBe('');
    }
  });

  it('measures the wrapper before the first paint, so the height does not jump', () => {
    const measure = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ width: 640 } as DOMRect);
    try {
      renderPreview(classicLayout);
      const wrapper = screen.getByRole('img', { name: description });
      expect((wrapper.firstElementChild as HTMLElement).style.transform).toBe('scale(0.5)');
      expect(wrapper.style.height).toBe('400px');
    } finally {
      measure.mockRestore();
    }
  });

  it('never enlarges the picture past its own size', () => {
    let notify: ResizeObserverCallback = () => undefined;
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        notify = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    renderPreview(classicLayout);
    const wrapper = screen.getByRole('img', { name: description });
    act(() => {
      notify([{ contentRect: { width: 2560 } } as ResizeObserverEntry], {} as ResizeObserver);
    });
    expect((wrapper.firstElementChild as HTMLElement).style.transform).toBe('scale(1)');
    expect(wrapper.style.height).toBe('800px');
  });

  it('scales the stage to the wrapper width and keeps the wrapper height in step', () => {
    let notify: ResizeObserverCallback = () => undefined;
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        notify = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    renderPreview(classicLayout);
    const wrapper = screen.getByRole('img', { name: description });
    act(() => {
      notify([{ contentRect: { width: 640 } } as ResizeObserverEntry], {} as ResizeObserver);
    });
    expect((wrapper.firstElementChild as HTMLElement).style.transform).toBe('scale(0.5)');
    expect(wrapper.style.height).toBe('400px');
  });

  describe('fitHeight', () => {
    const stageOf = () =>
      screen.getByRole('img', { name: description }).firstElementChild as HTMLElement;

    it('scales to the room below the picture, less one gap', () => {
      mockRoom(600);
      renderPreview(classicLayout, 'list', true);
      expect(stageOf().style.transform).toBe(`scale(${(600 - 100 - 16) / 800})`);
      expect(screen.getByRole('img', { name: description }).style.height).toBe('484px');
    });

    it('ignores the height when fitHeight is off', () => {
      mockRoom(600);
      renderPreview(classicLayout);
      expect(stageOf().style.transform).toBe('scale(1)');
    });

    it('never shrinks below the floor', () => {
      mockRoom(150);
      renderPreview(classicLayout, 'list', true);
      expect(stageOf().style.transform).toBe('scale(0.4)');
    });

    it('never enlarges past its own size when there is room to spare', () => {
      mockRoom(5000);
      renderPreview(classicLayout, 'list', true);
      expect(stageOf().style.transform).toBe('scale(1)');
    });

    it('measures again when the window is resized', () => {
      const height = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
        width: 2000,
        top: 100,
      } as DOMRect);
      renderPreview(classicLayout, 'list', true);
      height.mockReturnValue(900);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(stageOf().style.transform).toBe(`scale(${(900 - 100 - 16) / 800})`);
    });

    it('stays at 1 when it cannot measure', () => {
      renderPreview(classicLayout, 'list', true);
      expect(stageOf().style.transform).toBe('scale(1)');
    });
  });
});
