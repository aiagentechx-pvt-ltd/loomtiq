import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en';
import { UiKitProvider } from '../../provider/ui-provider';
import { installViewport } from '../../test/viewport';
import type { NavGroup } from '../nav-types';
import { ShellFrame } from '../shell-frame';
import { defaultLayout, mergeLayout, type LayoutConfig } from './config';
import { navLayouts } from './nav-layouts';
import { preloadNavParts } from './parts';
import { FLY_HOVER_DELAY_MS } from './parts/types';

const navigation: NavGroup[] = [
  {
    key: 'home',
    labelKey: 'nav.home',
    fixed: true,
    links: [{ key: 'my-home', labelKey: 'nav.home' }],
  },
  {
    key: 'sales',
    labelKey: 'nav.sales',
    links: [],
    sections: [
      {
        key: 'orders',
        labelKey: 'nav.sales.orders',
        links: [
          { key: 'sales-orders', labelKey: 'nav.sales.orders' },
          { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
        ],
      },
    ],
  },
  {
    key: 'inventory',
    labelKey: 'nav.inventory',
    links: [
      { key: 'stock', labelKey: 'nav.inventory.stock' },
      { key: 'quality', labelKey: 'nav.inventory.quality' },
    ],
  },
];

function gLayout(patch: Partial<LayoutConfig> = {}): LayoutConfig {
  return mergeLayout(defaultLayout, { nav: 'G', rail: 'icons', ...patch });
}

function renderG(
  initial: LayoutConfig = gLayout(),
  selectedKey = 'stock',
  scheme: 'light' | 'dark' = 'light',
) {
  let config = initial;
  const onNavigate = vi.fn();
  const onConfigChange = vi.fn();
  const frame = (next: LayoutConfig, key: string) => (
    <UiKitProvider colorScheme={scheme} density={next.density}>
      <ShellFrame
        config={next}
        navigation={navigation}
        selectedKey={key}
        onNavigate={onNavigate}
        onConfigChange={onConfigChange}
        header={<span>Header</span>}
      >
        <p>Page</p>
      </ShellFrame>
    </UiKitProvider>
  );
  const view = render(frame(config, selectedKey));
  const rerender = (next: LayoutConfig, key = selectedKey) => {
    config = next;
    view.rerender(frame(next, key));
  };
  onConfigChange.mockImplementation((patch: Partial<LayoutConfig>) => {
    rerender(mergeLayout(config, patch));
  });
  return {
    ...view,
    onNavigate,
    onConfigChange,
    get config() {
      return config;
    },
    rerender,
  };
}

let viewport: ReturnType<typeof installViewport>;

// The first render of the kit is slow too: pay for it here, under the hook's timeout, so no test
// carries it.
beforeAll(async () => {
  await preloadNavParts();
  const viewportForWarmUp = installViewport(1400);
  renderG();
  cleanup();
  viewportForWarmUp.restore();
});

beforeEach(() => {
  viewport = installViewport(1400);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  cleanup();
  viewport.restore();
  vi.useRealTimers();
});

describe('T02 fly pin on layout G', () => {
  it('TC1 opens on hover and focus, closes when they leave, and click pins', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { onConfigChange } = renderG();
    const sales = screen.getByRole('button', { name: en['nav.sales'] });
    expect(screen.queryByRole('navigation', { name: en['shell.nav.screens'] })).toBeNull();

    await user.hover(sales);
    act(() => {
      vi.advanceTimersByTime(FLY_HOVER_DELAY_MS);
    });
    expect(screen.getByRole('navigation', { name: en['shell.nav.screens'] })).toBeTruthy();
    expect(sales).toHaveAttribute('aria-expanded', 'true');

    await user.unhover(sales);
    act(() => {
      vi.advanceTimersByTime(FLY_HOVER_DELAY_MS);
    });
    expect(screen.queryByRole('navigation', { name: en['shell.nav.screens'] })).toBeNull();

    sales.focus();
    act(() => {
      vi.advanceTimersByTime(FLY_HOVER_DELAY_MS);
    });
    expect(screen.getByRole('navigation', { name: en['shell.nav.screens'] })).toBeTruthy();

    await user.click(sales);
    expect(onConfigChange).toHaveBeenCalledWith({ navPinned: true });
    expect(sales).toHaveAttribute('aria-expanded', 'true');
    await user.unhover(sales);
    act(() => {
      vi.advanceTimersByTime(FLY_HOVER_DELAY_MS);
    });
    expect(screen.getByRole('navigation', { name: en['shell.nav.screens'] })).toBeTruthy();
  });

  it('TC2 pinning a second module replaces the first; Collapse unpins', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderG();
    const sales = screen.getByRole('button', { name: en['nav.sales'] });
    const inventory = screen.getByRole('button', { name: en['nav.inventory'] });
    await user.click(sales);
    expect(within(screen.getByRole('navigation', { name: en['shell.nav.screens'] })).getByText(
      en['nav.sales'],
    )).toBeTruthy();

    await user.click(inventory);
    expect(sales).toHaveAttribute('aria-expanded', 'false');
    expect(inventory).toHaveAttribute('aria-expanded', 'true');
    expect(
      within(screen.getByRole('navigation', { name: en['shell.nav.screens'] })).getByText(
        en['nav.inventory'],
      ),
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: en['shell.nav.collapseFly'] }));
    expect(screen.queryByRole('navigation', { name: en['shell.nav.screens'] })).toBeNull();
    expect(inventory).toHaveAttribute('aria-expanded', 'false');
  });

  it('TC3 marks the current page and its module', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderG(gLayout(), 'stock');
    const inventory = screen.getByRole('button', { name: en['nav.inventory'] });
    expect(inventory).toHaveAttribute('aria-current', 'page');
    await user.click(inventory);
    expect(
      screen.getByRole('menuitem', { name: en['nav.inventory.stock'] }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('TC4 a pinned panel pushes on a wide screen and overlays below 1280', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const view = renderG();
    const inventory = screen.getByRole('button', { name: en['nav.inventory'] });
    await user.click(inventory);
    expect(view.onConfigChange).toHaveBeenCalledWith({ navPinned: true });
    expect(view.config.navPinned).toBe(true);
    const flyWidth = navLayouts.find((row) => row.id === 'G')?.chrome?.flyWidth;
    expect(flyWidth).toBe(244);
    expect(
      (view.container.querySelector('.lq-frame-column') as HTMLElement).style.paddingInlineStart,
    ).toBe(`${flyWidth}px`);

    act(() => {
      viewport.resize(1200);
    });
    view.rerender(view.config);
    expect((document.querySelector('.lq-frame-column') as HTMLElement).style.paddingInlineStart).toBe(
      '',
    );
    expect(screen.getByRole('navigation', { name: en['shell.nav.screens'] })).toBeTruthy();
  });

  it('TC5 every rail control has a name; Escape closes an unpinned panel', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderG();
    expect(screen.getByRole('button', { name: en['shell.nav.home'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: en['nav.sales'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: en['nav.inventory'] })).toBeTruthy();
    expect(screen.queryByRole('button', { name: en['nav.home'] })).toBeNull();

    const sales = screen.getByRole('button', { name: en['nav.sales'] });
    await user.hover(sales);
    act(() => {
      vi.advanceTimersByTime(FLY_HOVER_DELAY_MS);
    });
    const panel = screen.getByRole('navigation', { name: en['shell.nav.screens'] });
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(screen.queryByRole('navigation', { name: en['shell.nav.screens'] })).toBeNull();
    expect(document.activeElement).toBe(sales);
  });

  it.each(['light', 'dark'] as const)('TC6 has no axe violations in %s', async (scheme) => {
    vi.useRealTimers();
    const { container } = renderG(gLayout({ navPinned: true }), 'stock', scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  it('Keep open pins without a second click on the icon', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { onConfigChange } = renderG();
    const sales = screen.getByRole('button', { name: en['nav.sales'] });
    await user.hover(sales);
    act(() => {
      vi.advanceTimersByTime(FLY_HOVER_DELAY_MS);
    });
    await user.click(screen.getByRole('button', { name: en['shell.nav.keepOpen'] }));
    expect(onConfigChange).toHaveBeenCalledWith({ navPinned: true });
  });
});
