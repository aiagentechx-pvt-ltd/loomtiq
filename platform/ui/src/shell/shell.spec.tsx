import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { chromeSet } from '../theme/palette';
import { installViewport } from '../test/viewport';
import type { NavGroup } from './nav-types';
import { availablePresets } from './layout/available-presets';
import { defaultLayout, mergeLayout, type LayoutPatch } from './layout/config';
import { LayoutProvider, useLayout, type LayoutApi } from './layout/layout-provider';
import { LAYOUT_STORAGE_KEY } from './layout/storage';
import { AccessDenied, ComingSoon, UnexpectedError } from './status-pages';
import { PageFrame } from './page-frame';
import { AppShell, ScopeSwitcher, SideNav } from './shell';

function renderIn(node: ReactNode) {
  return render(<UiKitProvider>{node}</UiKitProvider>);
}

let viewport: ReturnType<typeof installViewport> | undefined;

/** A desktop viewport, where the frame shows the rail and screen list in place. */
function desktop() {
  viewport = installViewport(1400);
  return viewport;
}

afterEach(() => {
  cleanup();
  viewport?.restore();
  viewport = undefined;
});

const masterData: NavGroup[] = [
  {
    key: 'master-data',
    labelKey: 'nav.masterData',
    links: [
      { key: 'organisation', labelKey: 'nav.masterData.organisation' },
      { key: 'suppliers', labelKey: 'nav.masterData.suppliers' },
    ],
  },
];

function memoryStorage(stored: string | null = null) {
  const map = new Map<string, string>();
  if (stored !== null) {
    map.set(LAYOUT_STORAGE_KEY, stored);
  }
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

// The rail-and-screen-list frame the rail tests were written for: the default until ADR-0015.
const classicPatch: LayoutPatch = { nav: 'A', tabs: false, topColour: 'ink', railColour: 'ink' };

function Classic({ children }: { children: ReactNode }) {
  const [storage] = useState(() => memoryStorage());
  return (
    <LayoutProvider storage={storage} initialLayout={classicPatch}>
      {children}
    </LayoutProvider>
  );
}

// The screen-list tree that the tests of the tree and of the shell's own behaviour were written for.
const treePatch: LayoutPatch = {
  nav: 'C',
  rail: 'labels',
  topColour: 'cloud',
  railColour: 'stone',
};

function Tree({ children }: { children: ReactNode }) {
  const [storage] = useState(() => memoryStorage());
  return (
    <LayoutProvider storage={storage} initialLayout={treePatch}>
      {children}
    </LayoutProvider>
  );
}

const renderInTree = (node: ReactNode) => renderIn(<Tree>{node}</Tree>);

const openMenu = (name: string | RegExp) => {
  const button = screen.getByRole('button', { name });
  fireEvent.mouseDown(button);
  fireEvent.click(button);
};

const shell = {
  products: [{ id: 'loomtiq', labelKey: 'shell.product.loomtiq' as const, current: true }],
  scope: { branch: 'Main Branch', branches: [{ id: 'k1', label: 'Main Branch' }] },
  userName: 'Demo Manager',
  userRole: 'Planner',
  screenKey: 'nav.masterData.suppliers' as const,
  moduleKey: 'nav.masterData' as const,
};

// The first render of the shell and its menus is slow. Pay for it here, under the hook's timeout, so
// no test's own timeout carries it.
beforeAll(() => {
  desktop();
  renderInTree(<AppShell {...shell} globalSearch statusBar={{ environment: 'Production' }} />);
  openMenu('User menu');
  cleanup();
  viewport?.restore();
  viewport = undefined;
});

describe('the default frame', () => {
  function renderFrameAt(width: number, initialLayout: LayoutPatch) {
    viewport = installViewport(width);
    render(
      <LayoutProvider storage={memoryStorage()} initialLayout={initialLayout}>
        <AppShell {...shell} navigation={masterData} selectedKey="organisation">
          <p>page-content</p>
        </AppShell>
      </LayoutProvider>,
    );
    return screen.getByText('page-content').closest('.lq-frame');
  }

  it('#1369 TC8 the icon rail stands beside the header, with the mark on top as the way home', async () => {
    expect(renderFrameAt(1400, {})).toHaveAttribute('data-rail-full', 'true');
    const rail = await screen.findByRole('navigation', { name: 'Modules' });
    const first = within(rail).getAllByRole('button')[0];
    expect(first).toHaveAccessibleName('Home');
    expect(first?.querySelector('.lq-brand-mark')).not.toBeNull();
  });

  it.each([
    ['a rail with names', 1400, { rail: 'labels' }],
    ['the classic frame', 1400, { nav: 'A', rail: 'icons' }],
    ['a hidden rail', 1400, { rail: 'hidden' }],
    ['a narrow screen', 800, {}],
  ] as const)('#1369 TC8 the header keeps the full width with %s', (_name, width, layout) => {
    expect(renderFrameAt(width, layout)).toHaveAttribute('data-rail-full', 'false');
  });

  it('#7 TC2 shows the icon rail under a teal top bar, with the folded start the web app seeds', async () => {
    desktop();
    render(
      <LayoutProvider storage={memoryStorage()} initialLayout={{ collapsed: true }}>
        <AppShell {...shell} navigation={masterData} selectedKey="organisation" />
      </LayoutProvider>,
    );
    const rail = await screen.findByRole('navigation', { name: 'Modules' });
    expect(screen.queryByRole('navigation', { name: 'Screens' })).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Open screens' })).toBeTruthy();
    const teal = chromeSet('teal', 'light').bg;
    expect(screen.getByRole('banner').style.getPropertyValue('--lq-chrome-bg')).toBe(teal);
    expect(rail.style.getPropertyValue('--lq-chrome-bg')).toBe(teal);
  });
});

describe('shell presentation', () => {
  it('hides the product menu when this is the only product', () => {
    renderIn(<AppShell {...shell} />);
    expect(screen.queryByRole('button', { name: 'Switch product' })).toBeNull();
    expect(screen.getByText('loomtiq')).toBeTruthy();
  });

  it('shows a product menu when more than one product is passed', () => {
    renderIn(
      <AppShell
        {...shell}
        products={[
          { id: 'loomtiq', labelKey: 'shell.product.loomtiq', current: true },
          { id: 'sample-a', labelKey: 'shell.product.sampleA' },
        ]}
      />,
    );
    expect(screen.getByRole('button', { name: 'Switch product' })).toBeTruthy();
  });

  it('moves focus to the page on Esc and lists shortcuts on ?', () => {
    renderIn(<AppShell {...shell} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(document.activeElement).toBe(main);
    expect(main.querySelector('[data-slot="shell-header"]')).not.toBeNull();
    expect(main.querySelector('[data-slot="shell-footer"]')).not.toBeNull();
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it('keeps the header to one row: the scope can be cut short and the account shows initials', () => {
    const email = 'firstname.lastname.longer@example-company.test';
    renderIn(
      <AppShell
        {...shell}
        userName={email}
        notifications={{ unread: 1 }}
        scope={{
          ...shell.scope,
          timeZone: 'Asia/Kolkata',
          branches: [...shell.scope.branches, { id: 'k2', label: 'North' }],
        }}
      />,
    );
    // The badge shows the count, so its text is for a screen reader; hidden below 768px: the time zone.
    expect(screen.getByText('1 unread')).toHaveClass('lq-header-unread');
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByText('Times in Asia/Kolkata')).toHaveClass('lq-header-zone');
    const user = screen.getByRole('button', { name: 'User menu' });
    expect(user).toHaveClass('lq-header-user');
    // The button shows the initials; the menu's first item names the user.
    expect(within(user).getByText('FL')).toBeTruthy();
    // The initials take the header set's colour for text on the marker.
    const avatar = within(user).getByText('FL').closest<HTMLElement>('[style*="background"]');
    expect(avatar?.style.color).toBe('var(--lq-chrome-on-marker)');
    const scope = screen.getByRole('button', { name: /^Branch: / });
    expect(scope.closest('.lq-header-scope')?.parentElement).toHaveClass('lq-frame-header');
    expect(within(scope).getByText('Main Branch')).toHaveClass('lq-header-text');
    expect(user.closest('.lq-frame-header')).not.toBeNull();
  });

  it('shows the search, create button and status bar only when given', () => {
    desktop();
    const { unmount } = renderInTree(<AppShell {...shell} />);
    expect(screen.queryByRole('button', { name: 'Search screens' })).toBeNull();
    // Without the search, Ctrl+K is left to the browser.
    expect(fireEvent.keyDown(window, { key: 'k', ctrlKey: true })).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create' })).toBeNull();
    expect(screen.queryByRole('contentinfo')).toBeNull();
    unmount();

    const onCreate = vi.fn();
    const onHelp = vi.fn();
    renderInTree(
      <AppShell
        {...shell}
        globalSearch
        onCreate={onCreate}
        statusBar={{
          environment: 'Production',
          businessDate: '18/11/2026',
          version: '4.12',
          onHelp,
        }}
      />,
    );
    // The search's own behaviour is in global-search.spec.tsx.
    expect(screen.getByRole('button', { name: 'Search screens' })).toBeTruthy();
    expect(screen.getByText('Ctrl K')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    const status = within(screen.getByRole('contentinfo'));
    expect(status.getByText('Production')).toBeTruthy();
    expect(status.getByText('Business date 18/11/2026')).toBeTruthy();
    expect(status.getByText('Version 4.12')).toBeTruthy();
    expect(status.queryByRole('button', { name: 'Helpdesk' })).toBeNull();
    fireEvent.click(status.getByRole('button', { name: 'Help' }));
    expect(onHelp).toHaveBeenCalledTimes(1);
  });

  it('draws a module icon in the rail when the module has one, and a monogram when not', () => {
    desktop();
    const groups: NavGroup[] = [
      { ...masterData[0], iconKey: 'master-data' } as NavGroup,
      {
        key: 'sales',
        labelKey: 'nav.sales',
        links: [{ key: 'sales-orders', labelKey: 'nav.sales.orders' }],
      },
    ];
    render(
      <Classic>
        <AppShell {...shell} navigation={groups} />
      </Classic>,
    );
    const rail = within(screen.getByRole('navigation', { name: 'Modules' }));
    const drawn = rail.getByRole('button', { name: 'Master data' });
    expect(drawn.querySelector('svg')).not.toBeNull();
    expect(drawn.querySelector('.lq-frame-monogram')).toBeNull();
    const fallback = rail.getByRole('button', { name: 'Sales' });
    expect(fallback.querySelector('svg')).toBeNull();
    expect(fallback.querySelector('.lq-frame-monogram')).not.toBeNull();
  });

  it('renders one branch as text and lists two as a menu', () => {
    const { rerender } = renderIn(
      <ScopeSwitcher branch="Main Branch" branches={[{ id: 'k1', label: 'Main Branch' }]} />,
    );
    expect(screen.queryByRole('button', { name: /^Branch: / })).toBeNull();
    const onChange = vi.fn();
    rerender(
      <UiKitProvider>
        <ScopeSwitcher
          branch="Main Branch"
          activeBranchId="k1"
          branches={[
            { id: 'k1', label: 'Main Branch' },
            { id: 'k2', label: 'North Plant' },
          ]}
          onChange={onChange}
        />
      </UiKitProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /North Plant/ }));
    expect(onChange).toHaveBeenCalledWith('k2');
  });

  it('blocks a scope change while a form is dirty', () => {
    const onChange = vi.fn();
    renderIn(
      <ScopeSwitcher
        branch="Main Branch"
        activeBranchId="k1"
        dirty
        branches={[
          { id: 'k1', label: 'Main Branch' },
          { id: 'k2', label: 'North Plant' },
        ]}
        onChange={onChange}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /North Plant/ }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stay here' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(onChange).toHaveBeenCalledWith('k2');
  });

  it('hides an empty group and a group whose flag is off', () => {
    desktop();
    const groups: NavGroup[] = [
      { key: 'empty', labelKey: 'nav.sales', links: [] },
      {
        key: 'finance',
        labelKey: 'nav.finance',
        flag: 'finance',
        links: [{ key: 'finance-home', labelKey: 'nav.finance.home' }],
      },
      {
        key: 'master-data',
        labelKey: 'nav.masterData',
        links: [{ key: 'organisation', labelKey: 'nav.masterData.organisation' }],
      },
    ];
    const { rerender } = render(
      <Classic>
        <AppShell {...shell} flags={{ finance: false }} navigation={groups} />
      </Classic>,
    );
    const rail = () => within(screen.getByRole('navigation', { name: 'Modules' }));
    expect(screen.queryByText('Sales')).toBeNull();
    expect(screen.queryByText('Finance')).toBeNull();
    expect(rail().getByRole('button', { name: 'Master data' })).toBeTruthy();
    rerender(
      <Classic>
        <AppShell {...shell} flags={{ finance: true }} navigation={groups} />
      </Classic>,
    );
    expect(rail().getByRole('button', { name: 'Finance' })).toBeTruthy();
    expect(screen.queryByText('Sales')).toBeNull();
  });

  it('draws the header and the module rail on the chrome', () => {
    desktop();
    const { container } = render(
      <Classic>
        <AppShell {...shell} />
      </Classic>,
    );
    expect(container.querySelector('header.lq-chrome')).not.toBeNull();
    expect(screen.getByRole('navigation', { name: 'Modules' })).toHaveClass('lq-chrome');
  });

  it('builds the chrome for the page scheme and density', () => {
    render(
      <UiKitProvider colorScheme="dark" density="comfortable">
        <AppShell {...shell} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('banner').classList).toContain(
      `chrome-${defaultLayout.topColour}-dark-comfortable`,
    );
  });

  it('opens the unsaved-changes dialog from the header on the page theme', () => {
    const onChange = vi.fn();
    render(
      <UiKitProvider colorScheme="light">
        <AppShell
          {...shell}
          scope={{
            branch: 'Main Branch',
            activeBranchId: 'k1',
            dirty: true,
            branches: [
              { id: 'k1', label: 'Main Branch' },
              { id: 'k2', label: 'North Plant' },
            ],
            onChange,
          }}
        />
      </UiKitProvider>,
    );
    fireEvent.mouseDown(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('button', { name: /^Branch: / }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /North Plant/ }));
    expect(onChange).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Unsaved changes' });
    const layer = dialog.closest('.ant-modal-root');
    expect(layer?.classList).toContain('light-compact');
    expect(Array.from(layer?.classList ?? []).some((name) => name.startsWith('chrome-'))).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(onChange).toHaveBeenCalledWith('k2');
  });

  it('marks only the current module and screen', () => {
    desktop();
    const { container } = render(
      <Classic>
        <AppShell {...shell} selectedKey="organisation" navigation={masterData} />
      </Classic>,
    );
    const rail = screen.getByRole('navigation', { name: 'Modules' });
    expect(rail.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(within(rail).getByRole('button', { name: 'Master data' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const selected = container.querySelectorAll('.ant-menu-item-selected');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toHaveTextContent('Organisation');
  });

  it('marks only the current item with the chrome marker in the standalone side nav', () => {
    const { container } = renderIn(<SideNav groups={masterData} selectedKey="organisation" />);
    const markers = container.querySelectorAll('.lq-nav-marker');
    expect(markers).toHaveLength(1);
    expect(markers[0]?.closest('.ant-menu-item-selected')).not.toBeNull();
  });

  it('links breadcrumb ancestors through the host router and marks the current page', () => {
    const onCrumb = vi.fn();
    renderIn(
      <PageFrame
        crumbs={[
          { labelKey: 'nav.masterData' },
          { labelKey: 'nav.masterData.organisation', href: '/master-data/organisation' },
          { label: 'METALS' },
        ]}
        onCrumb={onCrumb}
        titleKey="nav.masterData.organisation"
      />,
    );
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByText('Master data').closest('a')).toBeNull();
    expect(within(trail).getByText('METALS')).toHaveAttribute('aria-current', 'page');
    for (const separator of trail.querySelectorAll('li[aria-hidden="true"]')) {
      expect(separator).toHaveTextContent('/');
    }

    const link = within(trail).getByRole('link', { name: 'Organisation' });
    expect(link).toHaveAttribute('href', '/master-data/organisation');
    fireEvent.click(link);
    expect(onCrumb).toHaveBeenCalledWith('/master-data/organisation');

    // A modified click is left to the browser, such as opening the screen in a new tab.
    onCrumb.mockClear();
    fireEvent.click(link, { ctrlKey: true });
    expect(onCrumb).not.toHaveBeenCalled();
  });

  it('renders the page frame, access denied, and an unexpected error code', () => {
    renderIn(
      <PageFrame
        crumbs={[{ labelKey: 'nav.masterData' }, { labelKey: 'nav.masterData.organisation' }]}
        titleKey="nav.masterData.organisation"
        actions={<button type="button">Save</button>}
      >
        <AccessDenied code="AUTH-005" />
      </PageFrame>,
    );
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Organisation' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'No access' })).toBeTruthy();
    expect(screen.getByText("You don't have access to this screen.")).toBeTruthy();
    expect(screen.getByText('Code AUTH-005')).toBeTruthy();
    const onReload = vi.fn();
    renderIn(<UnexpectedError code="SHELL-001" onReload={onReload} />);
    expect(screen.getByRole('heading', { name: 'Something went wrong.' })).toBeTruthy();
    expect(screen.getByText('Code SHELL-001')).toBeTruthy();
    expect(screen.queryByText(/correlation/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledOnce();
  });

  it('draws the status pages with the kit state drawings', () => {
    const { container } = renderIn(<UnexpectedError code="SHELL-001" onReload={() => undefined} />);
    expect(container.querySelector('svg[aria-hidden="true"]')?.getAttribute('width')).toBe('200');
    expect(container.querySelector('button:not(.ant-btn)')).toBeNull();
    cleanup();
    const soon = renderIn(<ComingSoon />);
    expect(screen.getByRole('status')).toHaveTextContent('Coming soon');
    expect(screen.getByRole('heading', { name: 'Coming soon' })).toBeTruthy();
    expect(soon.container.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe.each(availablePresets.map((preset) => [preset.key, preset] as const))(
  'AppShell header with the %s preset',
  (_key, preset) => {
    it('shows the scope switcher and the user menu', () => {
      desktop();
      const stored = JSON.stringify({
        config: mergeLayout(defaultLayout, preset.patch),
      });
      render(
        <LayoutProvider storage={memoryStorage(stored)}>
          <AppShell
            {...shell}
            scope={{
              company: 'Metals',
              branch: 'Main Branch',
              activeBranchId: 'k1',
              branches: [
                { id: 'k1', label: 'Main Branch' },
                { id: 'k2', label: 'North Plant' },
              ],
            }}
          />
        </LayoutProvider>,
      );
      const header = within(screen.getByRole('banner'));
      expect(header.getByRole('button', { name: 'Branch: Metals, Main Branch' })).toBeTruthy();
      expect(header.getByRole('button', { name: 'User menu' })).toBeTruthy();
      expect(header.getByRole('button', { name: 'Notifications' })).toBeTruthy();
    });
  },
);

describe('AppShell behaviour', () => {
  const navigation: NavGroup[] = [
    ...masterData,
    {
      key: 'finance',
      labelKey: 'nav.finance',
      flag: 'finance',
      links: [{ key: 'finance-home', labelKey: 'nav.finance.home' }],
    },
  ];

  it('leaves out every link of a group whose flag is off, and shows it when on', () => {
    desktop();
    const { rerender } = renderInTree(
      <AppShell
        {...shell}
        navigation={navigation}
        flags={{ finance: false }}
        selectedKey="finance-home"
      />,
    );
    expect(screen.queryByRole('button', { name: 'Finance' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Finance' })).toBeNull();
    expect(screen.queryByText('Finance')).toBeNull();
    rerender(
      <UiKitProvider>
        <Tree>
          <AppShell {...shell} navigation={navigation} flags={{ finance: true }} />
        </Tree>
      </UiKitProvider>,
    );
    expect(screen.getByRole('button', { name: 'Finance' })).toBeTruthy();
  });

  it('navigates by link key', () => {
    desktop();
    const onNavigate = vi.fn();
    renderInTree(
      <AppShell
        {...shell}
        navigation={masterData}
        selectedKey="organisation"
        onNavigate={onNavigate}
      />,
    );
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Screens' })).getByRole('menuitem', {
        name: 'Suppliers',
      }),
    );
    expect(onNavigate).toHaveBeenCalledWith('suppliers');
  });

  it('gives the user menu the sign-out form', () => {
    renderIn(<AppShell {...shell} signOutForm="sign-out-form" />);
    openMenu('User menu');
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    expect(signOut).toHaveAttribute('type', 'submit');
    expect(signOut).toHaveAttribute('form', 'sign-out-form');
    expect(signOut).toHaveClass('lq-menu-submit');
  });

  it('titles the document with the screen, the module and the product', () => {
    const { rerender } = renderIn(<AppShell {...shell} />);
    expect(document.title).toBe('Suppliers · Master data · loomtiq');
    rerender(
      <UiKitProvider>
        <AppShell {...shell} screenKey="nav.masterData.organisation" />
      </UiKitProvider>,
    );
    expect(document.title).toBe('Organisation · Master data · loomtiq');
  });

  it('runs search on / and save on Ctrl+S or Cmd+S, but not while typing', () => {
    const onSearch = vi.fn();
    const onSave = vi.fn();
    renderIn(
      <AppShell {...shell} onSearch={onSearch} onSave={onSave}>
        <input aria-label="Name" />
      </AppShell>,
    );
    fireEvent.keyDown(window, { key: '/' });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: '/' });
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it('opens the shortcuts from the user menu', () => {
    renderIn(<AppShell {...shell} />);
    openMenu('User menu');
    fireEvent.click(screen.getByText('Keyboard shortcuts'));
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it('opens Layout and colours from the user menu when the host provides it', () => {
    const onOpenLayout = vi.fn();
    renderIn(<AppShell {...shell} onOpenLayout={onOpenLayout} />);
    openMenu('User menu');
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items.indexOf('Keyboard shortcuts')).toBe(items.indexOf('Layout and colours') + 1);
    expect(items.indexOf('Sign out')).toBe(items.indexOf('Keyboard shortcuts') + 1);
    fireEvent.click(screen.getByText('Layout and colours'));
    expect(onOpenLayout).toHaveBeenCalledTimes(1);
  });

  it('names the user and their code first, then My profile and Change password, and Sign out last', () => {
    const onChangePassword = vi.fn();
    const onOpenProfile = vi.fn();
    renderIn(
      <AppShell
        {...shell}
        userCode="104382"
        onOpenLayout={vi.fn()}
        onOpenProfile={onOpenProfile}
        onChangePassword={onChangePassword}
      />,
    );
    openMenu('User menu');
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items[0]).toContain(shell.userName);
    expect(items[0]).toContain('104382');
    expect(items.slice(1)).toEqual([
      'My profile',
      'Change password',
      'Layout and colours',
      'Keyboard shortcuts',
      'Sign out',
    ]);
    fireEvent.click(screen.getByText('My profile'));
    expect(onOpenProfile).toHaveBeenCalledTimes(1);
    openMenu('User menu');
    fireEvent.click(screen.getByText('Change password'));
    expect(onChangePassword).toHaveBeenCalledTimes(1);
  });

  it('leaves Change password out of the user menu without a handler', () => {
    renderIn(<AppShell {...shell} />);
    openMenu('User menu');
    expect(screen.queryByText('Change password')).toBeNull();
  });

  it('leaves Layout and colours out of the user menu without a handler', () => {
    renderIn(<AppShell {...shell} />);
    openMenu('User menu');
    expect(screen.queryByText('Layout and colours')).toBeNull();
  });

  it('returns focus to the opener when Escape closes the navigation drawer', () => {
    renderIn(<AppShell {...shell} navigation={masterData} />);
    const open = within(screen.getByRole('banner')).getByRole('button', {
      name: 'Open navigation',
    });
    open.focus();
    fireEvent.click(open);
    const drawer = screen.getByRole('dialog', { name: 'Navigation' });
    const first = within(drawer).getByRole('button', { name: 'Master data' });
    first.focus();
    fireEvent.keyDown(first, { key: 'Escape' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    expect(open).toHaveFocus();
  });

  it('returns focus to the toggle, not main, when Escape closes the overlay side panel', () => {
    desktop();
    render(
      <LayoutProvider
        storage={memoryStorage()}
        initialLayout={{ ...treePatch, aside: { mode: 'overlay' } }}
      >
        <AppShell {...shell} navigation={masterData}>
          <PageFrame
            crumbs={[]}
            titleKey="nav.masterData.organisation"
            aside={{
              titleKey: 'nav.masterData.suppliers',
              content: <input aria-label="Note" />,
            }}
          />
        </AppShell>
      </LayoutProvider>,
    );
    const toggle = screen.getByRole('button', { name: 'Side panel' });
    fireEvent.click(toggle);
    const panel = screen.getByRole('complementary', { name: 'Suppliers' });
    expect(panel).toHaveFocus();
    // In a browser the shell's window-level Escape runs after the close has committed, so it
    // must not see this Escape at all.
    const reachedWindow = vi.fn();
    window.addEventListener('keydown', reachedWindow);
    fireEvent.keyDown(within(panel).getByRole('textbox', { name: 'Note' }), { key: 'Escape' });
    window.removeEventListener('keydown', reachedWindow);
    expect(reachedWindow).not.toHaveBeenCalled();
    expect(screen.queryByRole('complementary', { name: 'Suppliers' })).toBeNull();
    expect(toggle).toHaveFocus();
  });

  it('renders the header menus inside the kit root, on the chrome', async () => {
    renderIn(<AppShell {...shell} />);
    openMenu('User menu');
    const signOut = screen.getByText('Sign out');
    const root = signOut.closest<HTMLElement>('.lq-root');
    expect(root?.style.getPropertyValue('--lq-text') ?? '').not.toBe('');
    expect(root?.style.getPropertyValue('--lq-color-focus-ring') ?? '').not.toBe('');
    expect(signOut.closest('.lq-chrome')).not.toBeNull();
    expect(signOut.closest('header')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    const notifications = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(notifications.closest('.lq-root')).toBe(root);
  });

  it('paints the header menus with the top bar colour set', () => {
    render(
      <LayoutProvider
        storage={memoryStorage(JSON.stringify({ config: { topColour: 'cloud' }, preset: null }))}
      >
        <AppShell {...shell} />
      </LayoutProvider>,
    );
    openMenu('User menu');
    const signOut = screen.getByText('Sign out');
    const layer = signOut.closest<HTMLElement>('.lq-shell-layer');
    expect(layer?.style.getPropertyValue('--lq-chrome-bg')).toBe(chromeSet('cloud', 'light').bg);
    // antd puts the theme's cssVar key on the popup root, so the popup was built in the cloud theme.
    const popup = signOut.closest<HTMLElement>('.chrome-cloud-light-compact');
    expect(popup).not.toBeNull();
    expect(layer?.contains(popup)).toBe(true);
  });

  it('portals the dialogs to the body, scroll-locked, with the kit inside, off the chrome', () => {
    const { container } = renderIn(
      <AppShell
        {...shell}
        scope={{
          branch: 'Main Branch',
          activeBranchId: 'k1',
          dirty: true,
          branches: [
            { id: 'k1', label: 'Main Branch' },
            { id: 'k2', label: 'North Plant' },
          ],
        }}
      />,
    );
    // antd locks page scroll only for a dialog portalled to the body, so none sits in the app.
    const inKit = (inside: HTMLElement) => {
      expect(container.contains(inside)).toBe(false);
      const root = inside.closest<HTMLElement>('.lq-root');
      expect(root).not.toBeNull();
      expect(root?.style.getPropertyValue('--lq-text') ?? '').not.toBe('');
      expect(root?.style.getPropertyValue('--lq-color-focus-ring') ?? '').not.toBe('');
      expect(inside.closest('.lq-chrome')).toBeNull();
    };
    openMenu(/^Branch: /);
    fireEvent.click(screen.getByRole('menuitemradio', { name: /North Plant/ }));
    inKit(
      within(screen.getByRole('dialog', { name: 'Unsaved changes' })).getByRole('button', {
        name: 'Discard changes',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stay here' }));
    fireEvent.keyDown(document.body, { key: '?' });
    inKit(screen.getByText('? opens keyboard shortcuts.'));
  });
});

describe('AppShell with the layout provider', () => {
  let layout: LayoutApi;
  function Probe() {
    layout = useLayout();
    return null;
  }

  it('folds the screen list from the layout, and saves the fold', () => {
    desktop();
    const storage = memoryStorage();
    render(
      <LayoutProvider storage={storage} initialLayout={treePatch}>
        <Probe />
        <AppShell {...shell} navigation={masterData} selectedKey="organisation" />
      </LayoutProvider>,
    );
    const list = within(screen.getByRole('navigation', { name: 'Screens' }));
    fireEvent.click(list.getByRole('button', { name: 'Collapse navigation' }));
    expect(layout.config.collapsed).toBe(true);
    expect(list.getByRole('button', { name: 'Expand navigation' })).toBeTruthy();
    const saved = JSON.parse(storage.map.get(LAYOUT_STORAGE_KEY) ?? 'null') as {
      config: { collapsed: boolean };
    };
    expect(saved.config.collapsed).toBe(true);
  });

  it('folds the screen list below 1280px for display only, and unfolds when widened', () => {
    const view = desktop();
    const storage = memoryStorage();
    render(
      <LayoutProvider storage={storage} initialLayout={treePatch}>
        <Probe />
        <AppShell {...shell} navigation={masterData} selectedKey="organisation" />
      </LayoutProvider>,
    );
    const before = storage.map.get(LAYOUT_STORAGE_KEY);
    const screens = () => screen.getByRole('navigation', { name: 'Screens' });
    act(() => view.resize(1200));
    expect(screens().closest('.lq-frame-screens')).toHaveClass('is-collapsed');
    expect(within(screens()).queryByRole('button', { name: /navigation$/ })).toBeNull();
    expect(screen.queryByRole('separator', { name: 'Resize screen list' })).toBeNull();
    expect(layout.config.collapsed).toBe(false);
    expect(storage.map.get(LAYOUT_STORAGE_KEY)).toBe(before);
    act(() => view.resize(1400));
    expect(screens().closest('.lq-frame-screens')).not.toHaveClass('is-collapsed');
    expect(within(screens()).getByRole('button', { name: 'Collapse navigation' })).toBeTruthy();
    expect(storage.map.get(LAYOUT_STORAGE_KEY)).toBe(before);
  });

  it('moves the navigation into a drawer on a narrow screen without saving a fold', () => {
    const view = desktop();
    const storage = memoryStorage();
    render(
      <LayoutProvider storage={storage} initialLayout={treePatch}>
        <Probe />
        <AppShell {...shell} navigation={masterData} selectedKey="organisation" />
      </LayoutProvider>,
    );
    act(() => view.resize(800));
    expect(screen.queryByRole('navigation', { name: 'Screens' })).toBeNull();
    expect(layout.config.collapsed).toBe(false);
    const saved = JSON.parse(storage.map.get(LAYOUT_STORAGE_KEY) ?? 'null') as {
      config: { collapsed: boolean };
    };
    expect(saved.config.collapsed).toBe(false);
    act(() => view.resize(1400));
    expect(
      within(screen.getByRole('navigation', { name: 'Screens' })).getByRole('button', {
        name: 'Collapse navigation',
      }),
    ).toBeTruthy();
  });
});

describe('AppShell tabs bar', () => {
  const navigation: NavGroup[] = [
    { key: 'home', labelKey: 'nav.home', links: [{ key: 'my-home', labelKey: 'nav.home' }] },
    {
      key: 'master-data',
      labelKey: 'nav.masterData',
      links: [
        { key: 'organisation', labelKey: 'nav.masterData.organisation' },
        { key: 'suppliers', labelKey: 'nav.masterData.suppliers' },
        { key: 'items', labelKey: 'nav.masterData.items' },
      ],
    },
  ];
  const tabsOn = () => memoryStorage(JSON.stringify({ config: { tabs: true } }));
  const bar = () => screen.getByRole('navigation', { name: 'Open screens' });
  const tabNames = () =>
    within(bar())
      .getAllByRole('listitem')
      .map((item) => within(item).getAllByRole('button')[0]?.textContent);

  beforeEach(() => window.sessionStorage.clear());

  function Host({ start, onGo }: { start: string; onGo?: (key: string) => void }) {
    const [key, setKey] = useState(start);
    return (
      <LayoutProvider storage={tabsOn()}>
        <AppShell
          {...shell}
          navigation={navigation}
          selectedKey={key}
          onNavigate={(next) => {
            onGo?.(next);
            setKey(next);
          }}
        />
      </LayoutProvider>
    );
  }

  it('shows nothing with the tabs bar off', () => {
    desktop();
    render(
      <LayoutProvider storage={memoryStorage()} initialLayout={{ tabs: false }}>
        <AppShell {...shell} navigation={navigation} selectedKey="organisation" />
      </LayoutProvider>,
    );
    expect(screen.queryByRole('navigation', { name: 'Open screens' })).toBeNull();
  });

  it('opens each screen once, My Home first and without a close button', () => {
    desktop();
    render(<Host start="organisation" />);
    fireEvent.click(within(bar()).getByRole('button', { name: 'My Home' }));
    fireEvent.click(within(bar()).getByRole('button', { name: 'Organisation' }));
    fireEvent.click(within(bar()).getByRole('button', { name: 'My Home' }));
    fireEvent.click(within(bar()).getByRole('button', { name: 'Organisation' }));
    expect(tabNames()).toEqual(['My Home', 'Organisation']);
    expect(within(bar()).queryByRole('button', { name: 'Close My Home' })).toBeNull();
    expect(within(bar()).getByRole('button', { name: 'Close Organisation' })).toBeTruthy();
  });

  it('moves to the neighbour when the current screen closes, through onNavigate', () => {
    desktop();
    const onGo = vi.fn();
    window.sessionStorage.setItem('loomtiq.openScreens.v1', '["organisation","suppliers","items"]');
    render(<Host start="suppliers" onGo={onGo} />);
    expect(tabNames()).toEqual(['My Home', 'Organisation', 'Suppliers', 'Items and units']);
    fireEvent.click(within(bar()).getByRole('button', { name: 'Close Suppliers' }));
    expect(onGo).toHaveBeenCalledWith('items');
    expect(tabNames()).toEqual(['My Home', 'Organisation', 'Items and units']);
    expect(within(bar()).getByRole('button', { name: 'Items and units' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('closes another screen without navigating', () => {
    desktop();
    const onGo = vi.fn();
    window.sessionStorage.setItem('loomtiq.openScreens.v1', '["organisation","suppliers"]');
    render(<Host start="suppliers" onGo={onGo} />);
    fireEvent.click(within(bar()).getByRole('button', { name: 'Close Organisation' }));
    expect(onGo).not.toHaveBeenCalled();
    expect(tabNames()).toEqual(['My Home', 'Suppliers']);
  });

  it('restores from sessionStorage, tolerating garbage and screens that are gone', () => {
    desktop();
    window.sessionStorage.setItem('loomtiq.openScreens.v1', '["items",7,"gone",null,"items"]');
    render(<Host start="organisation" />);
    expect(tabNames()).toEqual(['My Home', 'Items and units', 'Organisation']);
    cleanup();
    window.sessionStorage.setItem('loomtiq.openScreens.v1', 'not json');
    render(<Host start="organisation" />);
    expect(tabNames()).toEqual(['My Home', 'Organisation']);
  });

  it('writes the open list to sessionStorage', () => {
    desktop();
    render(<Host start="organisation" />);
    expect(JSON.parse(window.sessionStorage.getItem('loomtiq.openScreens.v1') ?? 'null')).toEqual([
      'organisation',
    ]);
  });
});
