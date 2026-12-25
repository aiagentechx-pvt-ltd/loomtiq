import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en';
import { UiKitProvider } from '../../provider/ui-provider';
import { installViewport } from '../../test/viewport';
import type { NavGroup } from '../nav-types';
import { ShellFrame } from '../shell-frame';
import { defaultLayout, mergeLayout, navLayoutIds, type LayoutConfig } from './config';
import {
  isAvailable,
  navLayouts,
  resolveNavLayout,
  showsScreens,
  type NavLayout,
} from './nav-layouts';
import { deriveNav, moduleScreens } from './nav-model';
import { navParts, preloadNavParts } from './parts';
import type { OpenScreen } from './tabs-bar';

const Stub = () => null;

describe('the layout table', () => {
  it('has one row per layout id, in order', () => {
    expect(navLayouts.map((row) => row.id)).toEqual([...navLayoutIds]);
  });
  it('gives every row at least one region', () => {
    for (const row of navLayouts) expect(Object.keys(row.regions).length).toBeGreaterThan(0);
  });
  it('pins rows A and B', () => {
    expect(navLayouts.find((r) => r.id === 'A')?.regions).toEqual({
      strip: 'strip-bar',
      rail: 'rail',
      side: 'side-list',
    });
    expect(navLayouts.find((r) => r.id === 'B')?.regions).toEqual({
      rail: 'rail',
      side: 'side-group',
    });
  });

  it('gives the design shell row its chrome measures and fly pin', () => {
    expect(navLayouts.find((r) => r.id === 'G')?.chrome).toEqual({
      railIconsWidth: 68,
      flyWidth: 244,
      railItemMinHeight: 48,
      railItemMinHeightFolded: 52,
      railMarkerWidth: 4,
      railGlyphSize: 22,
      railFullHeight: true,
      railHomeMark: true,
      flyPin: true,
    });
  });
  it('is available only when every part is registered', () => {
    const a = navLayouts.find((r) => r.id === 'A');
    if (!a) throw new Error('no row A');
    expect(isAvailable(a, { rail: Stub, 'side-list': Stub })).toBe(false);
    expect(isAvailable(a, { rail: Stub, 'side-list': Stub, 'strip-bar': Stub })).toBe(true);
  });
  it('resolves an unavailable row to the default row', () => {
    const parts = { rail: Stub, 'side-list': Stub, 'strip-bar': Stub };
    expect(resolveNavLayout('E', parts).id).toBe(defaultLayout.nav);
    expect(resolveNavLayout('A', parts).id).toBe('A');
  });
  it('names every row in the catalogue', () => {
    for (const row of navLayouts) expect(en[row.nameKey]).toBeTruthy();
  });
});

// The shared suite: every layout the registry can draw must pass it.

const navigation: NavGroup[] = [
  {
    key: 'sales',
    labelKey: 'nav.sales',
    links: [],
    sections: [
      {
        key: 'master',
        labelKey: 'nav.purchasing.master',
        links: [
          { key: 'sales-orders', labelKey: 'nav.sales.orders' },
          { key: 'requisition', labelKey: 'nav.purchasing.requisition' },
        ],
      },
      {
        key: 'transaction',
        labelKey: 'nav.purchasing.transaction',
        links: [
          { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
          { key: 'receipt', labelKey: 'nav.purchasing.receipt' },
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
    key: 'inventory',
    labelKey: 'nav.inventory',
    links: [{ key: 'stock', labelKey: 'nav.inventory.stock' }],
  },
];

const targets = navigation.flatMap((module) =>
  moduleScreens(module).map((link) => ({ module, link })),
);

const railValues = ['labels', 'icons', 'hidden'] as const;

const cases: [string, string, LayoutConfig][] = navLayouts
  .filter((row) => isAvailable(row, navParts))
  .flatMap((row) =>
    row.regions.rail
      ? railValues.map((rail): [string, string, LayoutConfig] => [
          row.id,
          rail,
          mergeLayout(defaultLayout, { nav: row.id, rail }),
        ])
      : [
          [row.id, '-', mergeLayout(defaultLayout, { nav: row.id })] as [
            string,
            string,
            LayoutConfig,
          ],
        ],
  );

let viewport: ReturnType<typeof installViewport>;

// The parts outside the default layout load in their own chunk; load it once so they draw at once.
beforeAll(async () => {
  await preloadNavParts();
});

beforeEach(() => {
  viewport = installViewport(1400);
});

afterEach(() => {
  cleanup();
  viewport.restore();
});

const openScreens: OpenScreen[] = [
  { key: 'stock', labelKey: 'nav.inventory.stock' },
  { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
];

function frame(
  config: LayoutConfig,
  selectedKey: string,
  onNavigate: (key: string) => void = () => undefined,
  children?: ReactNode,
  tabs?: { onCloseScreen(key: string): void },
) {
  return (
    <UiKitProvider colorScheme={config.theme} density={config.density}>
      <ShellFrame
        config={config}
        navigation={navigation}
        selectedKey={selectedKey}
        onNavigate={onNavigate}
        onConfigChange={() => undefined}
        openScreens={tabs ? openScreens : undefined}
        onCloseScreen={tabs?.onCloseScreen}
      >
        {children}
      </ShellFrame>
    </UiKitProvider>
  );
}

type Press = (role: string, name: string) => Promise<void>;

const named = (key: 'shell.nav.module' | 'shell.nav.section' | 'shell.nav.screen', value: string) =>
  en[key].replace('{name}', value);

/**
 * The hops that reach `link` from wherever the frame is, one per kind of part the row has. Each
 * hop focuses a control and presses Enter. `here()` is the screen the frame shows now.
 */
async function walk(
  row: NavLayout,
  rail: string,
  module: NavGroup,
  link: { key: string; labelKey: keyof typeof en },
  press: Press,
  here: () => ReturnType<typeof deriveNav>,
) {
  const { regions } = row;
  const moduleName = en[module.labelKey];
  const openDrawer = () => press('button', en['shell.nav.open']);
  if (regions.rail && rail === 'hidden') {
    await openDrawer();
    await press('button', moduleName);
    if (!showsScreens(row, false)) {
      await openDrawer();
    }
  } else if (regions.rail) {
    await press('button', moduleName);
  } else if (regions.top === 'menu-button') {
    await openDrawer();
    await press('button', moduleName);
    await openDrawer();
  } else if (regions.top === 'top-row') {
    await press('menuitem', moduleName);
  } else if (regions.top === 'top-switcher') {
    await press('button', named('shell.nav.module', en[here().module?.labelKey ?? 'nav.home']));
    await press('menuitem', moduleName);
  } else if (regions.strip === 'strip-crumb') {
    await press('button', named('shell.nav.module', en[here().module?.labelKey ?? 'nav.home']));
    await press('menuitem', moduleName);
  } else if (regions.side === 'side-tree' || regions.title) {
    if (regions.title) {
      await press('button', en['shell.nav.menu']);
    }
    const branch = await screen.findByRole('menuitem', { name: moduleName });
    if (branch.getAttribute('aria-expanded') !== 'true') {
      await press('menuitem', moduleName);
    }
  }
  const section = module.sections?.find((entry) => entry.links.some((l) => l.key === link.key));
  if (section && regions.strip && regions.strip !== 'strip-crumb') {
    await press('menuitem', en[section.labelKey]);
  }
  if (section && regions.strip === 'strip-crumb') {
    const now = here();
    const shown = now.sections.find((entry) => entry.key === now.selectedSection);
    await press('button', named('shell.nav.section', en[shown?.labelKey ?? 'nav.home']));
    await press('menuitem', en[section.labelKey]);
  }
  if (regions.strip === 'strip-crumb') {
    const now = here();
    const shown = now.screens.find((entry) => entry.key === currentKey) ?? now.screens[0];
    await press('button', named('shell.nav.screen', en[shown?.labelKey ?? 'nav.home']));
  }
}

let currentKey = '';

/** Renders the frame and follows the keys it reports, as a host would. */
function drive(config: LayoutConfig, startKey: string) {
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  currentKey = startKey;
  const view = render(frame(config, startKey, onNavigate));
  // Focus the control, check it holds focus, press Enter, then follow the key the shell reported:
  // the frame is controlled. An antd Menu item may hand focus to an element inside it, so the
  // check is that the focused element is the control or sits within it.
  const press: Press = async (role, name) => {
    const control = await screen.findByRole(role, { name });
    act(() => control.focus());
    expect(control.contains(document.activeElement)).toBe(true);
    const before = onNavigate.mock.calls.length;
    if (role === 'menuitem') {
      // user-event sends Enter with keyCode 0, and the antd Menu reads the key code, so a menu
      // item gets the keydown a browser would send. Buttons take Enter through user-event.
      act(() => {
        fireEvent.keyDown(control, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      });
    } else {
      await user.keyboard('{Enter}');
    }
    if (onNavigate.mock.calls.length > before) {
      currentKey = onNavigate.mock.lastCall?.[0] as string;
      view.rerender(frame(config, currentKey, onNavigate));
    }
  };
  const here = () => deriveNav(navigation, {}, currentKey);
  return { press, here, onNavigate };
}

/** Opens whatever holds the current screen's link when the row does not show it already. */
async function reveal(row: NavLayout, rail: string, press: Press, linkName: string) {
  if (screen.queryByRole('menuitem', { name: linkName })) {
    return;
  }
  const { regions } = row;
  const current = deriveNav(navigation, {}, currentKey);
  const inDrawer = regions.rail && rail === 'hidden' && !showsScreens(row, false);
  if (inDrawer || regions.top === 'menu-button') {
    await press('button', en['shell.nav.open']);
  } else if (regions.fly && regions.rail) {
    await press('button', en[current.module?.labelKey ?? 'nav.home']);
  } else if (regions.fly) {
    await press('menuitem', en[current.module?.labelKey ?? 'nav.home']);
  } else if (regions.strip === 'strip-menus') {
    const section = current.sections.find((entry) => entry.key === current.selectedSection);
    await press('menuitem', en[section?.labelKey ?? 'nav.home']);
  } else if (regions.strip === 'strip-crumb') {
    await press('button', named('shell.nav.screen', linkName));
  } else if (regions.title) {
    await press('button', en['shell.nav.menu']);
  }
}

describe.each(cases)('layout %s, rail %s', (_id, rail, config) => {
  const row = resolveNavLayout(config.nav, navParts);

  it.each(targets.map((target) => [target.link.key, target] as const))(
    'reaches %s with the keyboard',
    async (_key, { module, link }) => {
      const { press, here, onNavigate } = drive(config, targets[0]?.link.key ?? '');
      await walk(row, rail, module, link, press, here);
      // A one-screen module on the rail has no fly-out: its own button opens the screen.
      if (
        row.regions.fly &&
        row.regions.rail &&
        rail !== 'hidden' &&
        moduleScreens(module).length === 1
      ) {
        expect(onNavigate).toHaveBeenLastCalledWith(link.key);
        return;
      }
      // The last Enter must report the target itself, not rely on an earlier hop having done so.
      const beforeLast = onNavigate.mock.calls.length;
      await press('menuitem', en[link.labelKey]);
      expect(onNavigate.mock.calls.length).toBeGreaterThan(beforeLast);
      expect(onNavigate).toHaveBeenLastCalledWith(link.key);
    },
    20000,
  );

  it('marks the current screen', async () => {
    const { press } = drive(config, 'purchase-orders');
    const name = en['nav.purchasing.orders'];
    await reveal(row, rail, press, name);
    const item = await screen.findByRole('menuitem', { name });
    const marked = screen
      .getAllByRole('navigation')
      .flatMap((region) => [...region.querySelectorAll('[aria-current="page"]')]);
    expect(marked.some((el) => el === item || item.contains(el))).toBe(true);
  });

  it('names every navigation landmark, each differently', () => {
    render(frame(config, 'purchase-orders'));
    // A row that keeps all navigation in the drawer has no landmark until it opens.
    const names = screen.queryAllByRole('navigation').map((nav) => nav.getAttribute('aria-label'));
    expect(names.every(Boolean)).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });
});

// A row that lists screens by itself keeps them out of the drawer; the side fly-out needs the rail.
const hiddenRailCases = cases.filter(
  ([id, rail]) =>
    rail === 'hidden' && showsScreens(resolveNavLayout(id as LayoutConfig['nav'], navParts), false),
);

describe.each(hiddenRailCases)('layout %s, rail %s, drawer', (_id, _rail, config) => {
  it('lists modules only on a wide screen, with landmark names still different', async () => {
    render(frame(config, 'purchase-orders'));
    await userEvent.setup().click(screen.getByRole('button', { name: en['shell.nav.open'] }));
    const drawer = screen.getByRole('dialog', { name: en['shell.nav.drawer'] });
    expect(within(drawer).getByRole('navigation', { name: en['shell.nav.label'] })).toBeTruthy();
    expect(within(drawer).queryByRole('navigation', { name: en['shell.nav.screens'] })).toBeNull();
    for (const { link } of targets) {
      expect(within(drawer).queryByRole('menuitem', { name: en[link.labelKey] })).toBeNull();
    }
    const names = screen
      .getAllByRole('navigation', { hidden: true })
      .map((nav) => nav.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(names.length);
  });
});

// These two re-render the whole frame once per layout, so they get the 20 s budget of the drawer test below.
it('keeps main, the slots and typed input across every layout change', async () => {
  const input = <input aria-label="note" />;
  const view = render(frame(cases[0]?.[2] ?? defaultLayout, 'stock', undefined, input));
  await userEvent.setup().type(screen.getByRole('textbox', { name: 'note' }), 'abc');
  const slots = () => [...view.container.querySelectorAll('[data-slot]')];
  const main = screen.getByRole('main');
  const before = slots();
  for (const [, , config] of cases) {
    view.rerender(frame(config, 'stock', undefined, input));
    expect(screen.getByRole('main')).toBe(main);
    const after = slots();
    expect(after).toHaveLength(before.length);
    after.forEach((node, index) => expect(node).toBe(before[index]));
    expect(screen.getByRole('textbox', { name: 'note' })).toHaveValue('abc');
  }
}, 20000);

describe.each(cases)('layout %s, rail %s, tabs bar', (_id, _rail, base) => {
  const config = mergeLayout(base, { tabs: true });
  const tabsName = { name: en['shell.tabs.label'] };

  it('draws the bar under the header and picks a screen', async () => {
    const onNavigate = vi.fn();
    render(frame(config, 'stock', onNavigate, undefined, { onCloseScreen: () => undefined }));
    const bar = screen.getByRole('navigation', tabsName);
    const names = screen.getAllByRole('navigation').map((nav) => nav.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(names.length);
    expect(
      within(bar)
        .getByRole('button', { name: en['nav.inventory.stock'] })
        .getAttribute('aria-current'),
    ).toBe('page');
    await userEvent
      .setup()
      .click(within(bar).getByRole('button', { name: en['nav.purchasing.orders'] }));
    expect(onNavigate).toHaveBeenCalledWith('purchase-orders');
  });

  it('is absent with tabs off', () => {
    render(
      frame(mergeLayout(config, { tabs: false }), 'stock', undefined, undefined, {
        onCloseScreen: () => undefined,
      }),
    );
    expect(screen.queryByRole('navigation', tabsName)).toBeNull();
  });
});

it('keeps main, the slots and typed input when the tabs bar and the layout change', async () => {
  const input = <input aria-label="note" />;
  const tabs = { onCloseScreen: () => undefined };
  const view = render(frame(cases[0]?.[2] ?? defaultLayout, 'stock', undefined, input, tabs));
  await userEvent.setup().type(screen.getByRole('textbox', { name: 'note' }), 'abc');
  const slots = () => [...view.container.querySelectorAll('[data-slot]')];
  const main = screen.getByRole('main');
  const before = slots();
  for (const [, , base] of cases) {
    for (const on of [true, false]) {
      view.rerender(frame(mergeLayout(base, { tabs: on }), 'stock', undefined, input, tabs));
      expect(screen.getByRole('main')).toBe(main);
      slots().forEach((node, index) => expect(node).toBe(before[index]));
      expect(screen.getByRole('textbox', { name: 'note' })).toHaveValue('abc');
      expect(screen.queryByRole('navigation', { name: en['shell.tabs.label'] }) !== null).toBe(on);
    }
  }
}, 20000);

it('keeps layout ids inside the table', () => {
  const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const owners = [
    'shell/layout/nav-layouts.ts',
    'shell/layout/config.ts',
    'shell/layout/storage.ts',
  ];
  const sources = (readdirSync(srcDir, { recursive: true }) as string[])
    .map((file) => file.replaceAll('\\', '/'))
    .filter(
      (file) => /\.tsx?$/.test(file) && !/\.(spec|stories)\./.test(file) && !owners.includes(file),
    );
  expect(sources.length).toBeGreaterThan(50);
  for (const file of sources) {
    expect(readFileSync(join(srcDir, file), 'utf8'), file).not.toMatch(/['"][A-L]['"]/);
  }
});

const narrowRows = navLayouts.filter((row) => isAvailable(row, navParts)).map((row) => row.id);

// Below `lg` the drawer is the only way to move, so it must reach every module and screen.
describe.each(narrowRows)('layout %s, narrow screen', (id) => {
  const row = resolveNavLayout(id, navParts);
  it('reaches every module and screen from the drawer', () => {
    viewport.resize(800);
    const config = mergeLayout(defaultLayout, { nav: id });
    const firstKey = targets[0]?.link.key ?? '';
    let current = firstKey;
    const view = render(frame(config, firstKey, (key) => go(key)));
    function go(key: string) {
      current = key;
      view.rerender(frame(config, key, go));
    }
    const openDrawer = () => {
      fireEvent.click(screen.getByRole('button', { name: en['shell.nav.open'] }));
      return within(screen.getByRole('dialog', { name: en['shell.nav.drawer'] }));
    };
    for (const { module, link } of targets) {
      fireEvent.click(openDrawer().getByRole('button', { name: en[module.labelKey] }));
      expect(current, `module ${module.key}`).toBe(moduleScreens(module)[0]?.key);
      // The drawer lists one section's screens only where the row's side list does; the strip picks it.
      const section = module.sections?.find((entry) => entry.links.includes(link));
      if (section && row.regions.side === 'side-list') {
        fireEvent.click(screen.getByRole('menuitem', { name: en[section.labelKey] }));
      }
      fireEvent.click(openDrawer().getByRole('menuitem', { name: en[link.labelKey] }));
      expect(current, `screen ${link.key}`).toBe(link.key);
    }
  }, 20000);
});

describe('with the real parts', () => {
  it('offers every row', () => {
    expect(navLayouts.filter((row) => isAvailable(row, navParts)).map((row) => row.id)).toEqual([
      ...navLayoutIds,
    ]);
  });
  it('shows the sections landmark for A and not for B', () => {
    const sections = { name: en['shell.nav.sections'] };
    const a = render(frame(mergeLayout(defaultLayout, { nav: 'A' }), 'purchase-orders'));
    expect(screen.queryByRole('navigation', sections)).not.toBeNull();
    a.unmount();
    render(frame(mergeLayout(defaultLayout, { nav: 'B' }), 'purchase-orders'));
    expect(screen.queryByRole('navigation', sections)).toBeNull();
  });
});
