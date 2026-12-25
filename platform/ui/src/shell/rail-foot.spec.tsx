import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installViewport } from '../test/viewport';
import { LayoutProvider, useLayout } from './layout/layout-provider';
import type { LayoutPatch } from './layout/config';
import type { NavGroup } from './nav-types';
import { AppShell, type AppShellProps } from './shell';

const WIDE = 1400;
const NARROW = 800;
/** The dropdown reads the old key code. */
const ESCAPE_KEY_CODE = 27;

let viewport: ReturnType<typeof installViewport> | undefined;

// The first render of the shell is slow. Pay for it here, under the hook's timeout.
beforeAll(() => {
  const warmUpViewport = installViewport(WIDE);
  renderShell();
  cleanup();
  warmUpViewport.restore();
});

beforeEach(() => {
  viewport = installViewport(WIDE);
});

afterEach(() => {
  cleanup();
  viewport?.restore();
});

const navigation: NavGroup[] = [
  { key: 'sales', labelKey: 'nav.sales', links: [{ key: 'orders', labelKey: 'nav.sales.orders' }] },
];

function SavedLayout() {
  const { theme, density } = useLayout().config;
  return <output aria-label="Saved layout">{`${theme} ${density}`}</output>;
}

// The foot is the same on every rail; the classic frame loads no lazy part.
const iconsRail: LayoutPatch = { nav: 'A', rail: 'icons' };

function renderShell(layout: LayoutPatch = {}, props: Partial<AppShellProps> = {}) {
  render(
    <LayoutProvider
      storage={{ getItem: () => null, setItem: () => undefined }}
      initialLayout={{ ...iconsRail, ...layout }}
    >
      <AppShell
        products={[{ id: 'loomtiq', labelKey: 'shell.product.loomtiq', current: true }]}
        scope={{ branch: 'Riverside plant' }}
        userName="Priya Nair"
        userRole=""
        screenKey="nav.sales.orders"
        moduleKey="nav.sales"
        navigation={navigation}
        selectedKey="orders"
        {...props}
      >
        <SavedLayout />
      </AppShell>
    </LayoutProvider>,
  );
}

const savedLayout = () => screen.getByRole('status', { name: 'Saved layout' });
const foot = () => within(screen.getByRole('region', { name: 'View and help' }));
const press = (name: string) => fireEvent.click(foot().getByRole('button', { name }));

function helpMenu() {
  return {
    items: [
      { key: 'raise', label: 'Raise a ticket' },
      { key: 'mine', label: 'My tickets', count: 3, countLabel: '3 open' },
    ],
    onChoose: vi.fn(),
    onOpenChange: vi.fn(),
  };
}

describe('Foot of the rail', () => {
  it('#1369 TC4 the theme button turns the app dark, and light on the next press', () => {
    renderShell({ theme: 'light' });
    const dark = foot().getByRole('button', { name: 'Dark theme' });
    expect(dark).toHaveAttribute('aria-pressed', 'false');
    press('Dark theme');
    expect(savedLayout()).toHaveTextContent('dark compact');
    expect(dark).toHaveAttribute('aria-pressed', 'true');
    press('Dark theme');
    expect(savedLayout()).toHaveTextContent('light compact');
  });

  it('#1369 TC4 the theme button leaves System for the opposite of what is shown', () => {
    renderShell({ theme: 'system' });
    press('Dark theme');
    expect(savedLayout()).toHaveTextContent('dark compact');
  });

  it('#1369 TC5 Floor view turns on the floor density, then the density the person had before', () => {
    renderShell({ theme: 'light', density: 'comfortable' });
    const floorView = foot().getByRole('button', { name: 'Floor view' });
    expect(floorView).toHaveAttribute('aria-pressed', 'false');
    press('Floor view');
    expect(savedLayout()).toHaveTextContent('light floor');
    expect(floorView).toHaveAttribute('aria-pressed', 'true');
    press('Floor view');
    expect(savedLayout()).toHaveTextContent('light comfortable');
  });

  it('#1369 TC5 Floor view kept from an earlier visit ends in the default density', () => {
    renderShell({ theme: 'light', density: 'floor' });
    press('Floor view');
    expect(savedLayout()).toHaveTextContent('light compact');
  });

  it('#1369 TC6 help opens the keyboard shortcuts for a person without a helpdesk', () => {
    renderShell();
    press('Help');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it('#1369 TC6 help offers the helpdesk entries, then the keyboard shortcuts', async () => {
    const help = helpMenu();
    renderShell({}, { help });
    const button = foot().getByRole('button', { name: 'Help' });
    press('Help');
    const menu = within(await screen.findByRole('menu', { name: 'Help' }));
    expect(help.onOpenChange).toHaveBeenLastCalledWith(true);
    expect(menu.getByText('3 open')).toBeTruthy();
    fireEvent.click(menu.getByRole('menuitem', { name: /Raise a ticket/ }));
    expect(help.onChoose).toHaveBeenCalledWith('raise', button);
    press('Help');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Keyboard shortcuts' }));
    const shortcuts = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(help.onChoose).toHaveBeenCalledTimes(1);
    fireEvent.click(within(shortcuts).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(button).toHaveFocus());
  });

  it.each(['Help', 'User menu'])(
    '#1369 TC7 Escape from the menu of %s closes it with focus back on its button, and then goes to the page',
    async (name) => {
      renderShell({}, { help: helpMenu() });
      const button = screen.getByRole('button', { name });
      button.focus();
      fireEvent.click(button);
      const entry = await screen.findByRole('menuitem', { name: 'Keyboard shortcuts' });
      fireEvent.keyDown(entry, { key: 'Escape', keyCode: ESCAPE_KEY_CODE });
      await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'false'));
      expect(button).toHaveFocus();
      fireEvent.keyDown(button, { key: 'Escape', keyCode: ESCAPE_KEY_CODE });
      expect(screen.getByRole('main')).toHaveFocus();
    },
  );

  it('#1369 TC7 the buttons are apart from the modules, and can take the focus', () => {
    renderShell();
    expect(
      foot()
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Floor view', 'Dark theme', 'Help']);
    for (const button of foot().getAllByRole('button')) {
      button.focus();
      expect(button).toHaveFocus();
    }
    const modules = within(screen.getByRole('navigation', { name: 'Modules' }));
    expect(modules.queryByRole('button', { name: 'Help' })).toBeNull();
  });

  it('#1369 TC7 the buttons show their names on a side menu with names', () => {
    renderShell({ rail: 'labels' });
    expect(foot().getByText('Floor view')).toBeVisible();
    expect(foot().getByText('Dark theme')).toBeVisible();
    expect(foot().getByText('Help')).toBeVisible();
  });

  it('#1369 TC7 the drawer of a narrow screen has them, and closes when help opens', async () => {
    viewport?.restore();
    viewport = installViewport(NARROW);
    const help = helpMenu();
    renderShell({}, { help });
    expect(screen.queryByRole('region', { name: 'View and help' })).toBeNull();
    const menuButton = screen.getByRole('button', { name: 'Open navigation' });
    fireEvent.click(menuButton);
    press('Help');
    fireEvent.click(await screen.findByRole('menuitem', { name: /Raise a ticket/ }));
    expect(help.onChoose).toHaveBeenCalledWith('raise', menuButton);
    await waitFor(() => expect(menuButton).toHaveAttribute('aria-expanded', 'false'));
  });
});
