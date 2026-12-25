import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { installViewport } from '../test/viewport';
import type { NavGroup } from './nav-types';
import { LayoutProvider } from './layout/layout-provider';
import { AppShell } from './shell';

let viewport: ReturnType<typeof installViewport> | undefined;

afterEach(() => {
  cleanup();
  viewport?.restore();
  viewport = undefined;
});

/** The screens this user holds: Administration has Roles, but not Users. */
const navigation: NavGroup[] = [
  {
    key: 'master-data',
    labelKey: 'nav.masterData',
    links: [
      { key: 'organisation', labelKey: 'nav.masterData.organisation' },
      { key: 'suppliers', labelKey: 'nav.masterData.suppliers' },
      { key: 'items', labelKey: 'nav.masterData.items' },
    ],
  },
  {
    key: 'administration',
    labelKey: 'nav.administration',
    links: [{ key: 'roles', labelKey: 'nav.administration.roles' }],
  },
];

// The search is the same in every frame; the tree frame it was written for loads no lazy part.
const treeFrame = { nav: 'C', rail: 'labels' } as const;
const noStorage = { getItem: () => null, setItem: () => undefined };

/** Renders the shell in the tree frame, or in the default frame when `frame` is `null`. */
function setup(frame: typeof treeFrame | null = treeFrame) {
  viewport = installViewport(1400);
  const onNavigate = vi.fn();
  render(
    <UiKitProvider>
      <LayoutProvider storage={noStorage} initialLayout={frame ?? undefined}>
        <button type="button">Before</button>
        <AppShell
          products={[{ id: 'loomtiq', labelKey: 'shell.product.loomtiq', current: true }]}
          scope={{ branch: 'Main Branch', branches: [{ id: 'k1', label: 'Main Branch' }] }}
          notifications={{ unread: 0, rows: [] }}
          userName="Demo Manager"
          userRole="Planner"
          screenKey="nav.masterData.organisation"
          moduleKey="nav.masterData"
          navigation={navigation}
          selectedKey="organisation"
          onNavigate={onNavigate}
          globalSearch
        />
      </LayoutProvider>
    </UiKitProvider>,
  );
  const trigger = screen.getByRole('button', { name: 'Search screens' });
  return { onNavigate, trigger };
}

/** Opens the command search and returns the combobox inside the dialog. */
function openSearch(via: 'hotkey' | 'click' | 'meta' = 'hotkey') {
  if (via === 'click') {
    fireEvent.click(screen.getByRole('button', { name: 'Search screens' }));
  } else if (via === 'meta') {
    fireEvent.keyDown(window, { key: 'K', metaKey: true });
  } else {
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  }
  return screen.getByRole('combobox', { name: 'Search screens' });
}

/** The dialog unmounts once closed (`destroyOnHidden`, no leave animation). */
function expectSearchClosed(trigger: HTMLElement) {
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('combobox', { name: 'Search screens' })).toBeNull();
}

/** Each option's screen name, in the order shown. */
const shown = () =>
  within(screen.getByRole('listbox', { name: 'Screens' }))
    .getAllByRole('option')
    .map((option) => option.querySelector('.lq-command-text')?.textContent);

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const press = (field: HTMLElement, key: string) => fireEvent.keyDown(field, { key });

// The first render of the shell and of the search is slow. Pay for it here, under the hook's
// timeout, so no test's own timeout carries it.
beforeAll(() => {
  setup();
  openSearch();
  cleanup();
  viewport?.restore();
  viewport = undefined;
});

describe('header search', () => {
  it('#1369 TC3 the box names documents where the app searches them', () => {
    render(
      <UiKitProvider>
        <AppShell
          products={[]}
          scope={{ branch: 'Main Branch' }}
          userName="Demo Manager"
          userRole=""
          screenKey="nav.home"
          moduleKey="nav.home"
          globalSearch
          documentSearch={{ search: vi.fn(), onOpen: vi.fn() }}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('button', { name: 'Search screens and documents' })).toHaveTextContent(
      'Search screens and documentsCtrl K',
    );
  });

  it('#1369 TC3 the box in the header says what it finds and opens the command search', () => {
    const { trigger } = setup();
    expect(trigger).toHaveTextContent('Search screensCtrl K');
    fireEvent.click(trigger);
    expect(screen.getByRole('combobox', { name: 'Search screens' })).toBeTruthy();
  });

  it('opens on Ctrl+K with every screen the user holds, focused in the field', () => {
    const { trigger } = setup();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog')).toBeNull();
    const field = openSearch();
    expect(document.activeElement).toBe(field);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(shown()).toEqual(['Organisation', 'Suppliers', 'Items and units', 'Roles']);
    const roles = screen.getByRole('option', { name: /Roles/ });
    expect(within(roles).getByText('Administration')).toBeTruthy();
  });

  it('closes on Escape and opens again on Cmd+K', () => {
    const { trigger } = setup();
    press(openSearch(), 'Escape');
    expectSearchClosed(trigger);
    openSearch('meta');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Search screens' })).toBeTruthy();
  });

  it('opens when the search button is clicked', () => {
    setup();
    const field = openSearch('click');
    expect(document.activeElement).toBe(field);
    expect(screen.getByRole('listbox', { name: 'Screens' })).toBeTruthy();
  });

  it('filters by screen name and by module name', () => {
    setup();
    const field = openSearch();
    type(field, 'SUPPL');
    expect(shown()).toEqual(['Suppliers']);
    expect(screen.getByRole('status')).toHaveTextContent('1 screen');
    type(field, 'administration');
    expect(shown()).toEqual(['Roles']);
    type(field, 'master');
    expect(shown()).toEqual(['Organisation', 'Suppliers', 'Items and units']);
    expect(screen.getByRole('status')).toHaveTextContent('3 screens');
  });

  it('says so when nothing matches', () => {
    setup();
    const field = openSearch();
    type(field, 'zzz');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('No screens match “zzz”');
    expect(field).not.toHaveAttribute('aria-controls');
    expect(field).not.toHaveAttribute('aria-activedescendant');
  });

  it('never offers a screen the user does not hold', () => {
    expect(navigation.some((group) => group.links.some((link) => link.key === 'users'))).toBe(
      false,
    );
    const { onNavigate } = setup();
    const field = openSearch();
    type(field, 'users');
    expect(screen.getByRole('status')).toHaveTextContent('No screens match “users”');
    press(field, 'Enter');
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('moves with the arrow keys and opens the active screen with Enter', async () => {
    const { onNavigate, trigger } = setup();
    const field = openSearch();
    const idOf = (index: number) => {
      const id = screen.getAllByRole('option')[index]?.id;
      if (!id) {
        throw new Error(`No option at ${index}`);
      }
      return id;
    };
    expect(field).toHaveAttribute('aria-activedescendant', idOf(0));
    press(field, 'ArrowDown');
    expect(field).toHaveAttribute('aria-activedescendant', idOf(1));
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    press(field, 'ArrowUp');
    press(field, 'ArrowUp');
    expect(field).toHaveAttribute('aria-activedescendant', idOf(3));
    press(field, 'ArrowDown');
    press(field, 'ArrowDown');
    press(field, 'Enter');
    expect(onNavigate).toHaveBeenCalledWith('suppliers');
    expectSearchClosed(trigger);
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('main')));
  });

  it('opens a screen when its option is clicked', () => {
    const { onNavigate, trigger } = setup();
    const field = openSearch();
    type(field, 'rol');
    fireEvent.click(screen.getByRole('option', { name: /Roles/ }));
    expect(onNavigate).toHaveBeenCalledWith('roles');
    expectSearchClosed(trigger);
  });

  it('closes on Escape, clears the query and puts focus back where it was', async () => {
    const { onNavigate, trigger } = setup();
    const before = screen.getByRole('button', { name: 'Before' });
    before.focus();
    const field = openSearch();
    expect(document.activeElement).toBe(field);
    type(field, 'sup');
    press(field, 'Escape');
    expectSearchClosed(trigger);
    await waitFor(() => expect(document.activeElement).toBe(before));
    expect(onNavigate).not.toHaveBeenCalled();
    expect(openSearch()).toHaveValue('');
  });

  it('opens in the default design shell too, once its lazy parts have loaded', async () => {
    setup(null);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(await screen.findByRole('combobox', { name: 'Search screens' })).toBeTruthy();
  });
});
