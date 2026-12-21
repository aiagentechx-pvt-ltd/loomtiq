import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en';
import { UiKitProvider } from '../../provider/ui-provider';
import { installViewport } from '../../test/viewport';
import type { NavGroup } from '../nav-types';
import { ShellFrame } from '../shell-frame';
import { defaultLayout, mergeLayout } from './config';
import { preloadNavParts } from './parts';
import { FLY_HOVER_DELAY_MS } from './parts/types';

const navigation: NavGroup[] = [
  {
    key: 'sales',
    labelKey: 'nav.sales',
    links: [
      { key: 'sales-orders', labelKey: 'nav.sales.orders' },
      { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
    ],
  },
  {
    key: 'inventory',
    labelKey: 'nav.inventory',
    links: [{ key: 'stock', labelKey: 'nav.inventory.stock' }],
  },
];

let viewport: ReturnType<typeof installViewport>;

// The fly-out part loads in its own chunk; loaded first, it renders as soon as it opens. The first
// render of the kit is slow too: pay for it here, under the hook's timeout, so no test carries it.
beforeAll(async () => {
  await preloadNavParts();
  const viewportForWarmUp = installViewport(1400);
  frame();
  cleanup();
  viewportForWarmUp.restore();
});

beforeEach(() => {
  viewport = installViewport(1400);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  viewport.restore();
});

function frame(rail: 'labels' | 'icons' = 'labels') {
  const onNavigate = vi.fn();
  render(
    <UiKitProvider>
      <ShellFrame
        config={mergeLayout(defaultLayout, { nav: 'G', rail })}
        navigation={navigation}
        selectedKey="stock"
        onNavigate={onNavigate}
        onConfigChange={() => undefined}
      >
        <input aria-label="note" />
      </ShellFrame>
    </UiKitProvider>,
  );
  return onNavigate;
}

const sales = () => screen.getByRole('button', { name: en['nav.sales'] });
const layer = () => screen.queryByRole('navigation', { name: en['shell.nav.screens'] });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('the rail fly-out on hover', () => {
  it('opens after the pointer rests on a module, without taking focus', () => {
    frame();
    const note = screen.getByRole('textbox', { name: 'note' });
    act(() => note.focus());
    fireEvent.pointerEnter(sales());
    wait(FLY_HOVER_DELAY_MS - 1);
    expect(layer()).toBeNull();
    wait(1);
    expect(layer()).not.toBeNull();
    expect(sales()).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).toBe(note);
  });

  it('does not open when the pointer only passes over the module', () => {
    frame();
    fireEvent.pointerEnter(sales());
    wait(FLY_HOVER_DELAY_MS / 2);
    fireEvent.pointerLeave(sales());
    wait(FLY_HOVER_DELAY_MS * 2);
    expect(layer()).toBeNull();
  });

  it('closes after the grace period, and stays open while the pointer is on the layer', () => {
    frame();
    fireEvent.pointerEnter(sales());
    wait(FLY_HOVER_DELAY_MS);
    fireEvent.pointerLeave(sales());
    fireEvent.pointerEnter(layer() as HTMLElement);
    wait(FLY_HOVER_DELAY_MS * 2);
    expect(layer()).not.toBeNull();
    fireEvent.pointerLeave(layer() as HTMLElement);
    wait(FLY_HOVER_DELAY_MS - 1);
    expect(layer()).not.toBeNull();
    wait(1);
    expect(layer()).toBeNull();
  });

  it('keeps a hovered layer open on click and moves focus into it', () => {
    frame();
    fireEvent.pointerEnter(sales());
    wait(FLY_HOVER_DELAY_MS);
    fireEvent.click(sales());
    wait(0);
    expect(layer()).not.toBeNull();
    expect(layer()?.contains(document.activeElement)).toBe(true);
    // Opened by click, it no longer closes when the pointer leaves.
    fireEvent.pointerLeave(sales());
    wait(FLY_HOVER_DELAY_MS * 2);
    expect(layer()).not.toBeNull();
  });

  it('gives a one-screen module no fly-out: it opens its screen and keeps its tooltip', () => {
    const onNavigate = frame('icons');
    const inventory = screen.getByRole('button', { name: en['nav.inventory'] });
    expect(inventory).not.toHaveAttribute('aria-haspopup');
    expect(sales()).toHaveAttribute('aria-haspopup');
    fireEvent.pointerEnter(inventory);
    wait(FLY_HOVER_DELAY_MS);
    expect(layer()).toBeNull();
    fireEvent.click(inventory);
    expect(onNavigate).toHaveBeenCalledWith('stock');
  });
});
