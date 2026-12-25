import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en';
import type { NavGroup } from './nav-types';
import type { LayoutPatch } from './layout/config';
import { LayoutProvider } from './layout/layout-provider';
import { AppShell, type ModulesLauncherProps } from './shell';
import { installViewport } from '../test/viewport';

let viewport: ReturnType<typeof installViewport> | undefined;

// The first render of the shell and its launcher is slow. Pay for it here, under the hook's timeout,
// so no test's own timeout carries it.
beforeAll(() => {
  const warmUpViewport = installViewport(1400);
  renderShell();
  fireEvent.click(screen.getByRole('button', { name: 'All modules' }));
  cleanup();
  warmUpViewport.restore();
});

beforeEach(() => {
  // A desktop viewport, where the frame shows the rail in place.
  viewport = installViewport(1400);
});

afterEach(() => {
  cleanup();
  viewport?.restore();
});

const navigation: NavGroup[] = [
  {
    key: 'home',
    labelKey: 'nav.home',
    iconKey: 'home',
    fixed: true,
    links: [{ key: 'my-home', labelKey: 'nav.home' }],
  },
  {
    key: 'purchasing',
    labelKey: 'nav.purchasing',
    iconKey: 'purchasing',
    links: [{ key: 'purchase-orders', labelKey: 'nav.purchasing.orders' }],
  },
  {
    key: 'sales',
    labelKey: 'nav.sales',
    iconKey: 'sales',
    links: [{ key: 'sales-orders', labelKey: 'nav.sales.orders' }],
  },
  {
    key: 'packing',
    labelKey: 'nav.packing',
    iconKey: 'packing',
    category: 'operations',
    links: [{ key: 'batches', labelKey: 'nav.packing.batches' }],
  },
  {
    key: 'processing',
    labelKey: 'nav.processing',
    iconKey: 'processing',
    category: 'operations',
    links: [{ key: 'processing-lots', labelKey: 'nav.processing.lots' }],
  },
];

const shell = {
  products: [{ id: 'loomtiq', labelKey: 'shell.product.loomtiq' as const, current: true }],
  scope: { branch: 'Riverside plant' },
  notifications: { unread: 0, rows: [] },
  userName: 'Priya Nair',
  userRole: '',
  screenKey: 'nav.purchasing.orders' as const,
  moduleKey: 'nav.purchasing' as const,
  navigation,
  selectedKey: 'purchase-orders',
};

// The rail lists the pins. Most tests use the classic frame, whose rail names each module.
const classicFrame: LayoutPatch = {
  nav: 'A',
  rail: 'labels',
  tabs: false,
  topColour: 'ink',
  railColour: 'ink',
};
/** The frame of the mockups: icons on a rail as tall as the window. */
const designFrame: LayoutPatch = { nav: 'G', rail: 'icons' };

function renderShell(modules: Partial<ModulesLauncherProps> = {}, initialLayout = classicFrame) {
  const onPinChange = vi.fn();
  const onNavigate = vi.fn();
  const stored = new Map<string, string>();
  render(
    <LayoutProvider
      storage={{
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => void stored.set(key, value),
      }}
      initialLayout={initialLayout}
    >
      <AppShell
        {...shell}
        onNavigate={onNavigate}
        modules={{ pinned: ['purchasing', 'packing'], onPinChange, ...modules }}
      >
        <p>page-content</p>
      </AppShell>
    </LayoutProvider>,
  );
  return { onPinChange, onNavigate };
}

const moreButton = () =>
  within(screen.getByRole('navigation', { name: 'Modules' })).getByRole('button', { name: 'More' });

const allModules = () => screen.getByRole('button', { name: 'All modules' });

function openLauncher() {
  fireEvent.click(allModules());
  return screen.getByRole('dialog', { name: 'All modules' });
}

const railNames = () =>
  within(screen.getByRole('navigation', { name: 'Modules' }))
    .getAllByRole('button')
    .map((button) => button.textContent);

describe('All modules launcher', () => {
  it('opens from the header, with the search focused and the modules in their groups', async () => {
    renderShell();
    expect(allModules()).toHaveAttribute('aria-expanded', 'false');
    const launcher = openLauncher();
    expect(allModules()).toHaveAttribute('aria-expanded', 'true');
    const search = within(launcher).getByRole('searchbox', { name: 'Find a module' });
    await waitFor(() => expect(search).toHaveFocus());
    const standard = within(launcher).getByRole('region', { name: 'Standard' });
    expect(
      within(standard)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([en['nav.purchasing'], 'Sales']);
    const operations = within(launcher).getByRole('region', { name: 'Operations' });
    expect(
      within(operations)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Packing', 'Processing']);
    // My Home is always on the rail; it is not a module to pin.
    expect(within(launcher).queryByRole('link', { name: 'My Home' })).toBeNull();
    expect(within(launcher).getByRole('link', { name: en['nav.purchasing'] })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('opens a module at its first screen and closes', () => {
    const { onNavigate } = renderShell();
    const launcher = openLauncher();
    fireEvent.click(within(launcher).getByRole('link', { name: 'Sales' }));
    expect(onNavigate).toHaveBeenCalledWith('sales-orders');
    expect(allModules()).toHaveAttribute('aria-expanded', 'false');
  });

  it('finds a module, and Enter opens the first match', () => {
    const { onNavigate } = renderShell();
    const launcher = openLauncher();
    const search = within(launcher).getByRole('searchbox', { name: 'Find a module' });
    fireEvent.change(search, { target: { value: 'proc' } });
    expect(
      within(launcher)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Processing']);
    expect(within(launcher).queryByRole('region', { name: 'Standard' })).toBeNull();
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onNavigate).toHaveBeenCalledWith('processing-lots');
  });

  it('says No match, and Clear brings every module back with focus in the search', async () => {
    renderShell();
    const launcher = openLauncher();
    const search = within(launcher).getByRole('searchbox', { name: 'Find a module' });
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(within(launcher).getByText('No match')).toBeTruthy();
    expect(within(launcher).queryAllByRole('link')).toHaveLength(0);
    fireEvent.click(within(launcher).getByRole('button', { name: 'Clear' }));
    expect(within(launcher).getAllByRole('link')).toHaveLength(4);
    await waitFor(() => expect(search).toHaveFocus());
  });

  it('pins and unpins a module', () => {
    const { onPinChange } = renderShell();
    const launcher = openLauncher();
    fireEvent.click(within(launcher).getByRole('button', { name: 'Pin Sales to rail' }));
    expect(onPinChange).toHaveBeenLastCalledWith(['purchasing', 'packing', 'sales']);
    fireEvent.click(within(launcher).getByRole('button', { name: 'Unpin Packing from rail' }));
    expect(onPinChange).toHaveBeenLastCalledWith(['purchasing']);
  });

  it('starts pins from every module when none are saved', () => {
    const { onPinChange } = renderShell({ pinned: null });
    expect(railNames()).toEqual([
      'My Home',
      en['nav.purchasing'],
      'Sales',
      'Packing',
      'Processing',
      'More',
    ]);
    const launcher = openLauncher();
    fireEvent.click(within(launcher).getByRole('button', { name: 'Unpin Sales from rail' }));
    expect(onPinChange).toHaveBeenLastCalledWith(['purchasing', 'packing', 'processing']);
  });

  it('Escape closes it with focus back on the All modules button', async () => {
    renderShell();
    const launcher = openLauncher();
    fireEvent.keyDown(launcher, { key: 'Escape' });
    expect(allModules()).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(allModules()).toHaveFocus());
  });

  it('closes when a press lands elsewhere in the header, leaving focus there', async () => {
    renderShell();
    openLauncher();
    const user = screen.getByRole('button', { name: 'User menu' });
    fireEvent.pointerDown(user);
    user.focus();
    await waitFor(() => expect(allModules()).toHaveAttribute('aria-expanded', 'false'));
    expect(user).toHaveFocus();
  });

  it('the grid button closes it again', async () => {
    renderShell();
    openLauncher();
    fireEvent.pointerDown(allModules());
    fireEvent.click(allModules());
    expect(allModules()).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(allModules()).toHaveFocus());
  });

  it('keeps Tab inside it while open', () => {
    renderShell();
    const launcher = openLauncher();
    const last = within(launcher).getAllByRole('button').at(-1) as HTMLElement;
    last.focus();
    fireEvent.keyDown(launcher, { key: 'Tab' });
    expect(within(launcher).getByRole('searchbox')).toHaveFocus();
    fireEvent.keyDown(launcher, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
  });
});

describe('The rail with pins', () => {
  it('shows My Home, the pinned modules in navigation order, then More', () => {
    renderShell({ pinned: ['packing', 'purchasing'] });
    expect(railNames()).toEqual(['My Home', en['nav.purchasing'], 'Packing', 'More']);
  });

  it('does not draw a pinned module the user no longer holds', () => {
    renderShell({ pinned: ['purchasing', 'gone-module'] });
    expect(railNames()).toEqual(['My Home', en['nav.purchasing'], 'More']);
  });

  it('More opens the launcher', () => {
    renderShell();
    fireEvent.click(moreButton());
    expect(screen.getByRole('dialog', { name: 'All modules' })).toBeTruthy();
  });

  it('#1369 TC9 on a full-height rail More opens the launcher and has the focus back after Escape', async () => {
    renderShell({}, designFrame);
    fireEvent.click(moreButton());
    const launcher = await screen.findByRole('dialog', { name: 'All modules' });
    await waitFor(() => expect(within(launcher).getByRole('searchbox')).toHaveFocus());
    fireEvent.keyDown(launcher, { key: 'Escape' });
    await waitFor(() => expect(moreButton()).toHaveFocus());
  });

  it('#1369 TC9 the grid button closes a launcher that More opened', () => {
    renderShell();
    fireEvent.click(moreButton());
    fireEvent.pointerDown(allModules());
    fireEvent.click(allModules());
    expect(allModules()).toHaveAttribute('aria-expanded', 'false');
  });
});
