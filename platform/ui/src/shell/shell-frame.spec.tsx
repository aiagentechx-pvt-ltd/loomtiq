import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { chromeColourIds, chromeSet } from '../theme/palette';
import { installViewport } from '../test/viewport';
import { en } from '../i18n/en';
import type { NavGroup } from './nav-types';
import { useAside } from './layout/slots';
import { availablePresets } from './layout/available-presets';
import { defaultLayout, mergeLayout, type LayoutConfig } from './layout/config';
import { resolveNavLayout } from './layout/nav-layouts';
import { navParts, preloadNavParts } from './layout/parts';
import { ShellFrame } from './shell-frame';

// The rail-and-screen-list frame these tests were written for: the default until ADR-0015.
const classicLayout = mergeLayout(defaultLayout, {
  nav: 'A',
  tabs: false,
  topColour: 'ink',
  railColour: 'ink',
  siderWidth: 232,
});

const navigation: NavGroup[] = [
  {
    key: 'sales',
    labelKey: 'nav.sales',
    links: [],
    sections: [
      {
        key: 'orders',
        labelKey: 'nav.sales.orders',
        links: [{ key: 'sales-orders', labelKey: 'nav.sales.orders' }],
      },
      {
        key: 'buying',
        labelKey: 'nav.purchasing',
        links: [
          { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
          { key: 'stock', labelKey: 'nav.inventory.stock' },
        ],
      },
    ],
  },
  {
    key: 'master-data',
    labelKey: 'nav.masterData',
    links: [
      { key: 'organisation', labelKey: 'nav.masterData.organisation' },
      { key: 'companies', labelKey: 'nav.masterData.companies' },
    ],
  },
  {
    key: 'finance',
    labelKey: 'nav.finance',
    flag: 'finance',
    links: [{ key: 'finance-home', labelKey: 'nav.finance.home' }],
  },
];

const originalMatchMedia = window.matchMedia;

/** Desktop: every min-width breakpoint matches; nothing else (colour scheme, motion) does. */
function mockDesktop() {
  window.matchMedia = ((query: string) =>
    ({
      matches: /^\(min-width: \d+px\)$/.test(query),
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
}

beforeEach(() => {
  mockDesktop();
});

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
});

function renderFrame(config: LayoutConfig, overrides: { selectedKey?: string } = {}) {
  const onNavigate = vi.fn();
  const onConfigChange = vi.fn();
  const view = render(
    <UiKitProvider colorScheme={config.theme} density={config.density}>
      <ShellFrame
        config={config}
        navigation={navigation}
        flags={{ finance: false }}
        selectedKey={overrides.selectedKey ?? 'stock'}
        onNavigate={onNavigate}
        onConfigChange={onConfigChange}
        header={<span>Header content</span>}
        statusBar={<span>Status content</span>}
      >
        <p>Page content</p>
      </ShellFrame>
    </UiKitProvider>,
  );
  return { ...view, onNavigate, onConfigChange };
}

function frameRoot(container: HTMLElement): HTMLElement {
  const root = container.querySelector<HTMLElement>('.lq-frame');
  if (!root) {
    throw new Error('no frame root');
  }
  return root;
}

// The parts outside the default layout load in their own chunk; load it before drawing them.
beforeAll(async () => {
  await preloadNavParts();
});

describe.each(availablePresets.map((preset) => [preset.key, preset] as const))(
  'ShellFrame with the %s preset',
  (_key, preset) => {
    const config = mergeLayout(classicLayout, preset.patch);
    // The screen list checks apply where the row has one; the shared suite covers the others.
    const withList = it.runIf(resolveNavLayout(config.nav, navParts).regions.side !== undefined);

    it('shows the module rail as the preset says', () => {
      renderFrame(config);
      const rail = screen.queryByRole('navigation', { name: 'Modules' });
      // A row with no rail region, such as the tree, lists its modules in the side menu.
      if (config.rail === 'hidden' || !resolveNavLayout(config.nav, navParts).regions.rail) {
        expect(rail).toBeNull();
        return;
      }
      expect(rail).not.toBeNull();
      const nav = within(rail as HTMLElement);
      const sales = nav.getByRole('button', { name: 'Sales' });
      expect(sales).toHaveAttribute('aria-current', 'page');
      expect(nav.getByRole('button', { name: 'Master data' })).not.toHaveAttribute('aria-current');
      expect(nav.queryByRole('button', { name: 'Finance' })).toBeNull();
      if (config.rail === 'icons') {
        expect(nav.queryByText('Sales')).toBeNull();
        expect(nav.queryByText('Master data')).toBeNull();
      } else {
        expect(nav.getByText('Sales')).toBeVisible();
      }
    });

    withList('shows the module bar only when the module nav is a bar', () => {
      renderFrame(config);
      const bar = screen.queryByRole('navigation', { name: 'Sections' });
      const list = within(screen.getByRole('navigation', { name: 'Screens' }));
      if (resolveNavLayout(config.nav, navParts).regions.strip) {
        expect(bar).not.toBeNull();
        const sections = within(bar as HTMLElement);
        expect(sections.getByRole('menuitem', { name: 'Sales orders' })).toBeTruthy();
        expect(sections.getByRole('menuitem', { name: en['nav.purchasing'] })).toBeTruthy();
        expect(list.queryByRole('menuitem', { name: 'Sales orders' })).toBeNull();
      } else {
        expect(bar).toBeNull();
        expect(list.getByRole('menuitem', { name: 'Sales orders' })).toBeTruthy();
        expect(list.getByText(en['nav.purchasing'])).toBeTruthy();
      }
      expect(list.getByRole('menuitem', { name: en['nav.inventory.stock'] })).toBeTruthy();
      expect(list.getByRole('menuitem', { name: 'Purchase orders' })).toBeTruthy();
    });

    withList('mirrors the frame for the end side, in the DOM order too', () => {
      const { container } = renderFrame(config);
      const root = frameRoot(container);
      expect(root).toHaveAttribute('data-nav-side', config.navSide);
      const list = screen.getByRole('navigation', { name: 'Screens' });
      const main = screen.getByRole('main');
      const listFirst = Boolean(
        list.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(listFirst).toBe(config.navSide === 'start');
      const handle = screen.getByRole('separator', { name: 'Resize screen list' });
      expect(handle).toHaveAttribute('aria-valuenow', String(config.siderWidth));
      const handleAfterList = Boolean(
        list.compareDocumentPosition(handle) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(handleAfterList).toBe(config.navSide === 'start');
    });

    it('shows the status bar only when it is on', () => {
      renderFrame(config);
      const footer = screen.queryByRole('contentinfo');
      if (config.statusBar) {
        expect(footer).not.toBeNull();
        expect(within(footer as HTMLElement).getByText('Status content')).toBeTruthy();
      } else {
        expect(footer).toBeNull();
        expect(screen.queryByText('Status content')).toBeNull();
      }
    });

    it('puts the page and its title and footer slots in main, the target of the skip link', () => {
      const { container } = renderFrame(config);
      expect(screen.getAllByRole('main')).toHaveLength(1);
      const main = screen.getByRole('main');
      expect(main).toHaveAttribute('id', 'main');
      expect(main).toHaveAttribute('tabindex', '-1');
      expect(container.querySelectorAll('main, [id="main"]')).toHaveLength(1);
      expect(within(main).getByText('Page content')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute(
        'href',
        '#main',
      );
      expect(within(screen.getByRole('banner')).getByText('Header content')).toBeTruthy();
      for (const slot of ['shell-header', 'shell-footer', 'shell-aside']) {
        const node = container.querySelector(`[data-slot="${slot}"]`);
        expect(node).not.toBeNull();
        expect(node).toBeEmptyDOMElement();
      }
      // The title row, which holds the title slot, comes first in main, the footer slot last; the
      // side panel is beside it.
      const header = container.querySelector('[data-slot="shell-header"]');
      const footer = container.querySelector('[data-slot="shell-footer"]');
      expect(header?.parentElement).toHaveClass('lq-frame-title-row');
      expect(main.firstElementChild).toBe(header?.parentElement);
      expect(footer?.parentElement).toBe(main);
      expect(main.lastElementChild).toBe(footer);
      expect(main.contains(container.querySelector('[data-slot="shell-aside"]'))).toBe(false);
      const sections = screen.queryByRole('navigation', { name: 'Sections' });
      if (sections) {
        expect(main.contains(sections)).toBe(false);
        expect(sections.compareDocumentPosition(main)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      }
    });
  },
);

describe('ShellFrame behaviour', () => {
  it('folds the screen list to icons, keeping names, and hides the resizer', () => {
    renderFrame(mergeLayout(classicLayout, { collapsed: true }));
    const list = within(screen.getByRole('navigation', { name: 'Screens' }));
    const stock = list.getByRole('menuitem', { name: en['nav.inventory.stock'] });
    expect(within(stock).getByText(en['nav.inventory.stock'])).toHaveClass('lq-frame-screen-label');
    expect(stock.closest('.lq-frame-screens')).toHaveClass('is-collapsed');
    expect(screen.queryByRole('separator')).toBeNull();
    expect(list.getByRole('button', { name: 'Expand navigation' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('shows open screen labels and toggles the fold through onConfigChange', () => {
    const { onConfigChange } = renderFrame(classicLayout);
    const list = within(screen.getByRole('navigation', { name: 'Screens' }));
    expect(
      list.getByRole('menuitem', { name: en['nav.inventory.stock'] }).closest('.lq-frame-screens'),
    ).not.toHaveClass('is-collapsed');
    fireEvent.click(list.getByRole('button', { name: 'Collapse navigation' }));
    expect(onConfigChange).toHaveBeenCalledWith({ collapsed: true });
  });

  it('has no resizer when resizing is off', () => {
    renderFrame(mergeLayout(classicLayout, { resizable: false }));
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('resizes from the keyboard, flipped when the navigation is at the end', () => {
    const start = renderFrame(classicLayout);
    fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowRight' });
    expect(start.onConfigChange).toHaveBeenCalledWith({ siderWidth: 240 });
    cleanup();
    const end = renderFrame(mergeLayout(classicLayout, { navSide: 'end' }));
    fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowRight' });
    expect(end.onConfigChange).toHaveBeenCalledWith({ siderWidth: 224 });
  });

  it('navigates to the first screen of a module, a section, or the screen clicked', () => {
    const { onNavigate } = renderFrame(classicLayout);
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Modules' })).getByRole('button', {
        name: 'Master data',
      }),
    );
    expect(onNavigate).toHaveBeenLastCalledWith('organisation');
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('menuitem', {
        name: 'Sales orders',
      }),
    );
    expect(onNavigate).toHaveBeenLastCalledWith('sales-orders');
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Screens' })).getByRole('menuitem', {
        name: 'Purchase orders',
      }),
    );
    expect(onNavigate).toHaveBeenLastCalledWith('purchase-orders');
  });

  it('lists a module without sections flat and shows no module bar', () => {
    renderFrame(classicLayout, { selectedKey: 'companies' });
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
    const list = within(screen.getByRole('navigation', { name: 'Screens' }));
    expect(list.getByRole('menuitem', { name: 'Organisation' })).toBeTruthy();
    expect(list.getByRole('menuitem', { name: 'Companies' })).toBeTruthy();
  });

  it('offers the navigation menu button when the rail is hidden', () => {
    renderFrame(mergeLayout(classicLayout, { rail: 'hidden' }));
    expect(screen.queryByRole('navigation', { name: 'Modules' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
    expect(screen.getByRole('navigation', { name: 'Modules' })).toBeInTheDocument();
  });

  it.each(chromeColourIds)('paints the header with the %s set', (colour) => {
    const { container } = renderFrame(mergeLayout(classicLayout, { topColour: colour }));
    const header = container.querySelector('header.lq-chrome') as HTMLElement;
    expect(header.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet(colour, 'light').bg);
  });

  it.each(chromeColourIds)('paints the rail with the %s set', (colour) => {
    renderFrame(mergeLayout(classicLayout, { railColour: colour }));
    const rail = screen.getByRole('navigation', { name: 'Modules' });
    expect(rail).toHaveClass('lq-chrome');
    expect(rail.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet(colour, 'light').bg);
  });

  it('draws the current module of the cloud rail in the current colour, the others muted', () => {
    renderFrame(mergeLayout(classicLayout, { railColour: 'cloud' }));
    const rail = screen.getByRole('navigation', { name: 'Modules' });
    expect(rail.style.getPropertyValue('--lq-chrome-current')).toBe(
      chromeSet('cloud', 'light').current,
    );
    const nav = within(rail);
    expect(nav.getByRole('button', { name: 'Sales' }).style.color).toBe(
      'var(--lq-chrome-current)',
    );
    expect(nav.getByRole('button', { name: 'Master data' }).style.color).not.toBe(
      'var(--lq-chrome-current)',
    );
  });

  it('reads the dark scheme for the header and the rail', () => {
    const { container } = renderFrame(
      mergeLayout(classicLayout, { theme: 'dark', topColour: 'cloud', railColour: 'cloud' }),
    );
    const header = container.querySelector('header.lq-chrome') as HTMLElement;
    const rail = screen.getByRole('navigation', { name: 'Modules' });
    expect(chromeSet('cloud', 'dark').bg).not.toBe(chromeSet('cloud', 'light').bg);
    expect(header.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('cloud', 'dark').bg);
    expect(rail.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('cloud', 'dark').bg);
  });

  it.each([
    ['ink', 'start'],
    ['ink', 'end'],
    ['cloud', 'start'],
    ['cloud', 'end'],
  ] as const)('draws the %s rail edge on the work area side (nav side %s)', (colour, navSide) => {
    renderFrame(mergeLayout(classicLayout, { railColour: colour, navSide }));
    const shadow = screen.getByRole('navigation', { name: 'Modules' }).style.boxShadow;
    expect(shadow).toContain('var(--lq-chrome-border)');
    expect(shadow.trim().startsWith('inset')).toBe(true);
    // The edge faces the work area: the right edge for a start rail, the left for an end rail.
    expect(shadow).toContain(navSide === 'start' ? 'inset -1px 0 0' : 'inset 1px 0 0');
  });

  it.each(['ink', 'cloud'] as const)(
    'leaves the drawer copy of the %s rail without an edge',
    (colour) => {
      renderFrame(mergeLayout(classicLayout, { rail: 'hidden', railColour: colour }));
      fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
      const drawer = screen.getByRole('dialog', { name: 'Navigation' });
      const rail = within(drawer).getByRole('navigation', { name: 'Modules' });
      expect(rail.style.boxShadow).toBe('');
    },
  );

  it('paints the header and the rail independently', () => {
    const { container } = renderFrame(
      mergeLayout(classicLayout, { topColour: 'deep', railColour: 'cloud' }),
    );
    const header = container.querySelector('header.lq-chrome') as HTMLElement;
    const rail = screen.getByRole('navigation', { name: 'Modules' });
    expect(header.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('deep', 'light').bg);
    expect(rail.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('cloud', 'light').bg);
    expect(chromeSet('deep', 'light').bg).not.toBe(chromeSet('cloud', 'light').bg);
  });

  it('keeps the drawer copy of the rail on ink, or on the page for cloud', () => {
    const open = (railColour: 'ink' | 'cloud' | 'deep') => {
      renderFrame(mergeLayout(classicLayout, { rail: 'hidden', railColour }));
      fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }));
      const drawer = screen.getByRole('dialog', { name: 'Navigation' });
      return within(drawer).getByRole('navigation', { name: 'Modules' });
    };
    const ink = open('ink');
    expect(ink).toHaveClass('lq-chrome');
    expect(ink.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('ink', 'light').bg);
    cleanup();
    expect(open('deep').style.getPropertyValue('--lq-chrome-bg')).toBe(
      chromeSet('ink', 'light').bg,
    );
    cleanup();
    expect(open('cloud')).not.toHaveClass('lq-chrome');
  });

  it('keeps the page mounted when the layout changes', () => {
    function Draft() {
      const [value, setValue] = useState('');
      return <input aria-label="Draft" value={value} onChange={(e) => setValue(e.target.value)} />;
    }
    const frame = (config: LayoutConfig) => (
      <UiKitProvider>
        <ShellFrame
          config={config}
          navigation={navigation}
          flags={{}}
          selectedKey="stock"
          onNavigate={() => undefined}
          onConfigChange={() => undefined}
        >
          <Draft />
        </ShellFrame>
      </UiKitProvider>
    );
    const { rerender } = render(frame(classicLayout));
    fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), {
      target: { value: 'unsaved' },
    });
    for (const patch of [
      { navSide: 'end' as const },
      { collapsed: true },
      { railColour: 'cloud' as const },
      { topColour: 'deep' as const, railColour: 'mist' as const },
      { rail: 'hidden' as const, statusBar: false },
      { nav: 'B' as const },
    ]) {
      rerender(frame(mergeLayout(classicLayout, patch)));
      expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('unsaved');
    }
  });

  it('keeps main and the slots when a colour changes', () => {
    const frame = (config: LayoutConfig) => (
      <UiKitProvider>
        <ShellFrame
          config={config}
          navigation={navigation}
          flags={{}}
          selectedKey="stock"
          onNavigate={() => undefined}
          onConfigChange={() => undefined}
        >
          <input aria-label="Draft" />
        </ShellFrame>
      </UiKitProvider>
    );
    const { container, rerender } = render(frame(classicLayout));
    const nodes = [
      container.querySelector('main'),
      ...container.querySelectorAll('[data-slot]'),
      screen.getByRole('textbox', { name: 'Draft' }),
    ];
    fireEvent.change(nodes[nodes.length - 1] as HTMLElement, { target: { value: 'kept' } });
    rerender(frame(mergeLayout(classicLayout, { topColour: 'deep', railColour: 'cloud' })));
    const after = [
      container.querySelector('main'),
      ...container.querySelectorAll('[data-slot]'),
      screen.getByRole('textbox', { name: 'Draft' }),
    ];
    expect(after).toHaveLength(nodes.length);
    after.forEach((node, index) => expect(node).toBe(nodes[index]));
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('kept');
  });

  it('marks no module current when no module holds the selected screen', () => {
    renderFrame(classicLayout, { selectedKey: 'nowhere' });
    const rail = within(screen.getByRole('navigation', { name: 'Modules' }));
    for (const button of rail.getAllByRole('button')) {
      expect(button).not.toHaveAttribute('aria-current');
    }
  });

  it('writes the screen list width once, when a drag ends, and shows it live meanwhile', () => {
    const { container, onConfigChange } = renderFrame(classicLayout);
    const handle = screen.getByRole('separator', { name: 'Resize screen list' });
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 110, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 130, pointerId: 1 });
    expect(onConfigChange).not.toHaveBeenCalled();
    expect(handle).toHaveAttribute('aria-valuenow', '262');
    expect(container.querySelector<HTMLElement>('.lq-frame-screens')?.style.width).toBe('262px');
    fireEvent.pointerUp(handle, { clientX: 130, pointerId: 1 });
    expect(onConfigChange).toHaveBeenCalledTimes(1);
    expect(onConfigChange).toHaveBeenCalledWith({ siderWidth: 262 });
  });

  it('drops a screen list width being dragged when the handle goes away mid-drag', () => {
    const frame = (config: LayoutConfig) => (
      <UiKitProvider>
        <ShellFrame
          config={config}
          navigation={navigation}
          selectedKey="stock"
          onNavigate={() => undefined}
          onConfigChange={() => undefined}
        />
      </UiKitProvider>
    );
    const { container, rerender } = render(frame(classicLayout));
    const width = () => container.querySelector<HTMLElement>('.lq-frame-screens')?.style.width;
    const handle = screen.getByRole('separator', { name: 'Resize screen list' });
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 130, pointerId: 1 });
    expect(width()).toBe('262px');
    rerender(frame(mergeLayout(classicLayout, { collapsed: true })));
    rerender(frame(classicLayout));
    expect(width()).toBe('232px');
  });

  it('drops a dragged width when the screen turns narrow mid-drag', () => {
    const viewport = installViewport(1400);
    try {
      const { container } = renderFrame(classicLayout);
      const handle = screen.getByRole('separator', { name: 'Resize screen list' });
      fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientX: 130, pointerId: 1 });
      act(() => viewport.resize(800));
      act(() => viewport.resize(1400));
      expect(container.querySelector<HTMLElement>('.lq-frame-screens')?.style.width).toBe('232px');
    } finally {
      viewport.restore();
    }
  });

  it('shows the status bar only when it is on and has content', () => {
    const frame = (statusBar: boolean, content?: string) => (
      <UiKitProvider>
        <ShellFrame
          config={mergeLayout(classicLayout, { statusBar })}
          navigation={navigation}
          onNavigate={() => undefined}
          onConfigChange={() => undefined}
          statusBar={content}
        />
      </UiKitProvider>
    );
    const { rerender } = render(frame(true));
    expect(screen.queryByRole('contentinfo')).toBeNull();
    rerender(frame(true, 'Branch time 09:14'));
    expect(screen.getByRole('contentinfo')).toHaveTextContent('Branch time 09:14');
    rerender(frame(false, 'Branch time 09:14'));
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(screen.queryByText('Branch time 09:14')).toBeNull();
  });

  it('folds the screen list below 1280px without writing the fold, and offers no toggle', () => {
    const viewport = installViewport(1200);
    try {
      const { onConfigChange } = renderFrame(classicLayout);
      const list = screen.getByRole('navigation', { name: 'Screens' });
      expect(list.closest('.lq-frame-screens')).toHaveClass('is-collapsed');
      expect(within(list).queryByRole('button', { name: /navigation$/ })).toBeNull();
      expect(screen.queryByRole('separator', { name: 'Resize screen list' })).toBeNull();
      act(() => viewport.resize(1280));
      expect(
        screen.getByRole('navigation', { name: 'Screens' }).closest('.lq-frame-screens'),
      ).not.toHaveClass('is-collapsed');
      expect(screen.getByRole('separator', { name: 'Resize screen list' })).toBeTruthy();
      expect(onConfigChange).not.toHaveBeenCalled();
    } finally {
      viewport.restore();
    }
  });

  it('names the navigation drawer apart from the navigation inside it, rail or not', () => {
    window.matchMedia = originalMatchMedia;
    for (const config of [classicLayout, mergeLayout(classicLayout, { rail: 'hidden' })]) {
      renderFrame(config);
      fireEvent.click(
        within(screen.getByRole('banner')).getByRole('button', { name: 'Open navigation' }),
      );
      const drawer = screen.getByRole('dialog', { name: 'Navigation' });
      expect(within(drawer).getByRole('navigation', { name: 'Screens' })).toBeTruthy();
      expect(screen.queryByRole('dialog', { name: 'Modules' })).toBeNull();
      cleanup();
    }
  });

  it('returns focus to the opener when Escape closes the navigation drawer', () => {
    window.matchMedia = originalMatchMedia;
    renderFrame(classicLayout);
    const open = within(screen.getByRole('banner')).getByRole('button', {
      name: 'Open navigation',
    });
    open.focus();
    fireEvent.click(open);
    const drawer = screen.getByRole('dialog', { name: 'Navigation' });
    const first = within(drawer).getByRole('button', { name: 'Sales' });
    first.focus();
    fireEvent.keyDown(first, { key: 'Escape' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    expect(open).toHaveFocus();
  });

  it('returns focus to the opener when a pick closes the navigation drawer', () => {
    const viewport = installViewport(1400);
    try {
      renderFrame(mergeLayout(classicLayout, { rail: 'hidden' }));
      const open = within(screen.getByRole('banner')).getByRole('button', {
        name: 'Open navigation',
      });
      open.focus();
      fireEvent.click(open);
      const drawer = screen.getByRole('dialog', { name: 'Navigation' });
      const pick = within(drawer).getByRole('button', { name: 'Master data' });
      pick.focus();
      fireEvent.click(pick);
      expect(open).toHaveAttribute('aria-expanded', 'false');
      expect(open).toHaveFocus();
    } finally {
      viewport.restore();
    }
  });

  it('gives the navigation drawer the kit variables, outside the page root', () => {
    window.matchMedia = originalMatchMedia;
    renderFrame(classicLayout);
    fireEvent.click(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Open navigation' }),
    );
    const rail = within(screen.getByRole('dialog', { name: 'Navigation' })).getByRole(
      'navigation',
      { name: 'Modules' },
    );
    const root = rail.closest<HTMLElement>('.lq-root');
    expect(root?.style.getPropertyValue('--lq-chrome-bg') ?? '').not.toBe('');
    expect(root?.style.getPropertyValue('--lq-color-focus-ring') ?? '').not.toBe('');
  });

  it('forgets an open navigation drawer when the screen widens', () => {
    const viewport = installViewport(800);
    try {
      renderFrame(classicLayout);
      const open = () =>
        within(screen.getByRole('banner')).getByRole('button', { name: 'Open navigation' });
      fireEvent.click(open());
      expect(open()).toHaveAttribute('aria-expanded', 'true');
      act(() => viewport.resize(1400));
      expect(
        within(screen.getByRole('banner')).queryByRole('button', { name: 'Open navigation' }),
      ).toBeNull();
      act(() => viewport.resize(800));
      expect(open()).toHaveAttribute('aria-expanded', 'false');
    } finally {
      viewport.restore();
    }
  });

  it('replaces the rail and screen list with a drawer on a narrow screen', () => {
    window.matchMedia = originalMatchMedia;
    const { onNavigate } = renderFrame(classicLayout);
    expect(screen.queryByRole('navigation', { name: 'Modules' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Screens' })).toBeNull();
    const open = within(screen.getByRole('banner')).getByRole('button', {
      name: 'Open navigation',
    });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(open);
    const drawer = within(screen.getByRole('dialog'));
    expect(drawer.getByRole('navigation', { name: 'Modules' })).toBeTruthy();
    fireEvent.click(drawer.getByRole('menuitem', { name: en['nav.inventory.stock'] }));
    expect(onNavigate).toHaveBeenCalledWith('stock');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
  });
});

describe('ShellFrame in preview mode', () => {
  function renderPreview(config: LayoutConfig) {
    const onConfigChange = vi.fn();
    const view = render(
      <UiKitProvider colorScheme={config.theme} density={config.density}>
        <ShellFrame
          preview
          config={config}
          navigation={navigation}
          selectedKey="stock"
          onNavigate={() => undefined}
          onConfigChange={onConfigChange}
          header={<span>Header content</span>}
        >
          <p>Page content</p>
        </ShellFrame>
      </UiKitProvider>,
    );
    return { ...view, onConfigChange };
  }

  it('draws the wide frame whatever the viewport', () => {
    const viewport = installViewport(700);
    try {
      renderPreview(classicLayout);
      expect(screen.getByRole('navigation', { name: 'Modules' })).toBeInTheDocument();
      const list = screen.getByRole('navigation', { name: 'Screens' });
      expect(list.closest('.lq-frame-screens')).not.toHaveClass('is-collapsed');
      expect(screen.queryByRole('button', { name: 'Open navigation' })).toBeNull();
      expect(screen.queryByRole('dialog', { name: 'Navigation' })).toBeNull();
    } finally {
      viewport.restore();
    }
  });

  it('has no main landmark, id, skip link, resizer or fold button', () => {
    const { container, onConfigChange } = renderPreview(classicLayout);
    expect(screen.queryByRole('main')).toBeNull();
    expect(container.querySelector('main, [id="main"]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Skip to content' })).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
    const list = within(screen.getByRole('navigation', { name: 'Screens' }));
    expect(list.queryByRole('button', { name: /navigation$/ })).toBeNull();
    const work = container.querySelector('.lq-frame-work > div');
    expect(work).not.toBeNull();
    expect(work).not.toHaveAttribute('tabindex');
    expect(work?.querySelector('.lq-frame-main')).toHaveTextContent('Page content');
    expect(onConfigChange).not.toHaveBeenCalled();
  });

  it('never writes the config, even when a page opens the side panel', () => {
    function OpenAside() {
      const aside = useAside();
      return <button onClick={() => aside.setOpen(true)}>Open panel</button>;
    }
    const frame = (preview: boolean, onConfigChange: () => void) => (
      <UiKitProvider>
        <ShellFrame
          preview={preview}
          config={classicLayout}
          navigation={navigation}
          selectedKey="stock"
          onNavigate={() => undefined}
          onConfigChange={onConfigChange}
        >
          <OpenAside />
        </ShellFrame>
      </UiKitProvider>
    );
    const live = vi.fn();
    render(frame(false, live));
    fireEvent.click(screen.getByRole('button', { name: 'Open panel' }));
    expect(live).toHaveBeenCalledWith({ aside: { open: true } });
    cleanup();
    const still = vi.fn();
    render(frame(true, still));
    fireEvent.click(screen.getByRole('button', { name: 'Open panel' }));
    expect(still).not.toHaveBeenCalled();
  });

  it('offers no navigation menu button, even with the rail hidden', () => {
    renderPreview(mergeLayout(classicLayout, { rail: 'hidden' }));
    expect(screen.queryByRole('button', { name: 'Open navigation' })).toBeNull();
  });

  it('keeps its hook order when preview turns on and off on a mounted frame', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const frame = (preview: boolean) => (
        <UiKitProvider>
          <ShellFrame
            preview={preview}
            config={classicLayout}
            navigation={navigation}
            selectedKey="stock"
            onNavigate={() => undefined}
            onConfigChange={() => undefined}
          />
        </UiKitProvider>
      );
      const { rerender } = render(frame(false));
      rerender(frame(true));
      rerender(frame(false));
      expect(screen.getByRole('main')).toBeInTheDocument();
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
    }
  });
});
