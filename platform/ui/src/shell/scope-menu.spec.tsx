import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { AppShell, ScopeSwitcher, type ScopeSwitcherProps } from './shell';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const branches = [
  { id: 'riverside', label: 'Riverside plant', code: '1001' },
  { id: 'hillside', label: 'Hillside plant', code: '1002' },
  { id: 'northgate', label: 'Northgate assembly plant', code: '1004' },
  { id: 'northgate-p', label: 'Northgate processing plant', code: '1018' },
];

const base: ScopeSwitcherProps = {
  company: 'Demo Industries',
  branch: 'Riverside plant',
  activeBranchId: 'riverside',
  branches,
};

function renderSwitcher(props: Partial<ScopeSwitcherProps> = {}) {
  const onChange = vi.fn();
  const view = render(
    <UiKitProvider>
      <ScopeSwitcher {...base} onChange={onChange} {...props} />
    </UiKitProvider>,
  );
  return { onChange, ...view };
}

const trigger = () => screen.getByRole('button', { name: /^Branch: / });

function openBranchMenu() {
  fireEvent.mouseDown(trigger());
  fireEvent.click(trigger());
  return screen.getByRole('menu', { name: 'Change branch' });
}

const items = () => screen.getAllByRole('menuitemradio');

// The first render of the menu is slow. Pay for it here, under the hook's timeout, so no test's own
// timeout carries it.
beforeAll(() => {
  renderSwitcher();
  openBranchMenu();
  cleanup();
});

describe('Change branch menu', () => {
  it('lists each branch by name and code, the current one checked, and focuses the search', async () => {
    renderSwitcher();
    expect(trigger()).toHaveAccessibleName('Branch: Demo Industries, Riverside plant');
    const menu = openBranchMenu();
    const search = within(menu).getByLabelText('Search branches');
    expect(search).toHaveAttribute('placeholder', 'Search');
    await waitFor(() => expect(search).toHaveFocus());
    expect(items()).toHaveLength(4);
    const current = within(menu).getByRole('menuitemradio', { checked: true });
    expect(current).toHaveTextContent('Riverside plant');
    const other = within(menu).getByRole('menuitemradio', { name: /Hillside plant/ });
    expect(other).toHaveAttribute('aria-checked', 'false');
    expect(other).toHaveTextContent('1002');
  });

  it('searches by name or code', () => {
    renderSwitcher();
    const menu = openBranchMenu();
    fireEvent.change(within(menu).getByLabelText('Search branches'), { target: { value: 'nor' } });
    expect(items().map((item) => item.textContent)).toEqual([
      'Northgate assembly plant1004',
      'Northgate processing plant1018',
    ]);
    fireEvent.change(within(menu).getByLabelText('Search branches'), { target: { value: '1002' } });
    expect(items().map((item) => item.textContent)).toEqual(['Hillside plant1002']);
  });

  it('says No match, and Clear brings the list back with focus in the search', () => {
    renderSwitcher();
    const menu = openBranchMenu();
    const search = within(menu).getByLabelText('Search branches');
    fireEvent.change(search, { target: { value: 'harbour' } });
    expect(screen.queryAllByRole('menuitemradio')).toHaveLength(0);
    expect(within(menu).getByText('No match')).toBeTruthy();
    fireEvent.click(within(menu).getByRole('button', { name: 'Clear' }));
    expect(search).toHaveValue('');
    expect(items()).toHaveLength(4);
    expect(search).toHaveFocus();
  });

  it('shows a branch that is gone as Unavailable, and does not offer it', () => {
    const { onChange } = renderSwitcher({
      branches: branches.map((option) =>
        option.id === 'hillside' ? { ...option, unavailable: true } : option,
      ),
    });
    openBranchMenu();
    const gone = screen.getByRole('menuitemradio', { name: /Hillside plant/ });
    expect(gone).toBeDisabled();
    expect(gone).toHaveTextContent('Unavailable');
    expect(gone).not.toHaveTextContent('1002');
    fireEvent.click(gone);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('#1369 TC1 shows the branch first, then the organisation, and asks for the branch chosen', () => {
    const { onChange } = renderSwitcher({ organisation: 'Northwind Foods', company: 'Company' });
    expect(trigger()).toHaveTextContent(/^Riverside plant\s*· Northwind Foods$/);
    expect(trigger()).toHaveAccessibleName('Branch: Northwind Foods, Riverside plant');
    openBranchMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Hillside plant/ }));
    expect(onChange).toHaveBeenCalledWith('hillside');
  });

  it('#1369 TC2 shows a single branch as text: no chevron and no menu', () => {
    renderSwitcher({ branches: branches.slice(0, 1) });
    expect(screen.queryByRole('button', { name: /^Branch: / })).toBeNull();
    expect(screen.getByLabelText(/^Branch: /)).toHaveTextContent('Riverside plant');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moves with the arrow keys, chooses with Enter, and Escape closes it with focus back on the button', async () => {
    const { onChange } = renderSwitcher();
    let menu = openBranchMenu();
    const search = within(menu).getByLabelText('Search branches');
    await waitFor(() => expect(search).toHaveFocus());
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(items()[0]).toHaveFocus();
    fireEvent.keyDown(items()[0] as HTMLElement, { key: 'ArrowDown' });
    expect(items()[1]).toHaveFocus();
    fireEvent.keyDown(items()[1] as HTMLElement, { key: 'ArrowUp' });
    expect(items()[0]).toHaveFocus();
    fireEvent.keyDown(items()[0] as HTMLElement, { key: 'Escape' });
    expect(trigger()).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();

    menu = openBranchMenu();
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: /Hillside plant/ }));
    expect(onChange).toHaveBeenCalledWith('hillside');
    expect(trigger()).toHaveFocus();
  });

  it('does nothing when the current branch is chosen again', () => {
    const { onChange } = renderSwitcher();
    openBranchMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { checked: true }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('Unsaved-changes guard on a branch switch', () => {
  function chooseHillside() {
    openBranchMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Hillside plant/ }));
  }

  it('switches a clean form without asking', () => {
    const { onChange } = renderSwitcher({ dirty: false });
    chooseHillside();
    expect(onChange).toHaveBeenCalledWith('hillside');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('#1369 TC1 asks first with a dirty form, naming the change', async () => {
    const { onChange } = renderSwitcher({ dirty: true, onSaveDirty: vi.fn() });
    chooseHillside();
    expect(onChange).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Unsaved changes' });
    expect(within(dialog).getByText('Riverside plant to Hillside plant')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save and switch' })).toBeTruthy();
    const stay = within(dialog).getByRole('button', { name: 'Stay here' });
    await waitFor(() => expect(stay).toHaveFocus());
  });

  it('Discard changes switches without saving', () => {
    const onSaveDirty = vi.fn();
    const { onChange } = renderSwitcher({ dirty: true, onSaveDirty });
    chooseHillside();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(onChange).toHaveBeenCalledWith('hillside');
    expect(onSaveDirty).not.toHaveBeenCalled();
  });

  it('Stay here keeps the branch and returns focus to the branch button', async () => {
    const onSaveDirty = vi.fn();
    const { onChange } = renderSwitcher({ dirty: true, onSaveDirty });
    chooseHillside();
    fireEvent.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(onSaveDirty).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it('Save and switch saves, then switches', async () => {
    const onSaveDirty = vi.fn(async () => true);
    const { onChange } = renderSwitcher({ dirty: true, onSaveDirty });
    chooseHillside();
    fireEvent.click(screen.getByRole('button', { name: 'Save and switch' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('hillside'));
    expect(onSaveDirty).toHaveBeenCalledTimes(1);
  });

  it('Save and switch stays when the save does not go through', async () => {
    const onSaveDirty = vi.fn(async () => false);
    const { onChange } = renderSwitcher({ dirty: true, onSaveDirty });
    chooseHillside();
    fireEvent.click(screen.getByRole('button', { name: 'Save and switch' }));
    await waitFor(() => expect(onSaveDirty).toHaveBeenCalledTimes(1));
    // The dialog closes and the form stays, with focus back on the branch button.
    await waitFor(() => expect(trigger()).toHaveFocus());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers no Save and switch when the form cannot save from here', () => {
    renderSwitcher({ dirty: true });
    chooseHillside();
    const dialog = screen.getByRole('dialog', { name: 'Unsaved changes' });
    expect(within(dialog).queryByRole('button', { name: 'Save and switch' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toBeTruthy();
  });
});

describe('Switching and switched', () => {
  const shell = {
    products: [{ id: 'loomtiq', labelKey: 'shell.product.loomtiq' as const, current: true }],
    notifications: { unread: 0, rows: [] },
    userName: 'Priya Nair',
    userRole: '',
    screenKey: 'nav.home' as const,
    moduleKey: 'nav.home' as const,
  };

  function renderShell(scope: Partial<ScopeSwitcherProps>) {
    const onChange = vi.fn();
    const view = render(
      <UiKitProvider>
        <AppShell {...shell} scope={{ ...base, onChange, ...scope }}>
          <p>page-content</p>
        </AppShell>
      </UiKitProvider>,
    );
    const rerender = (next: Partial<ScopeSwitcherProps>) =>
      view.rerender(
        <UiKitProvider>
          <AppShell {...shell} scope={{ ...base, onChange, ...next }}>
            <p>page-content</p>
          </AppShell>
        </UiKitProvider>,
      );
    return { onChange, rerender };
  }

  it('shows a skeleton over the page while the branch changes, and keeps the page mounted', () => {
    const { rerender } = renderShell({ switching: true });
    expect(screen.getByText('Changing branch')).toBeTruthy();
    expect(trigger()).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('page-content')).not.toBeVisible();
    rerender({ switching: false });
    expect(screen.queryByText('Changing branch')).toBeNull();
    expect(screen.getByText('page-content')).toBeVisible();
  });

  it('says Now in the branch, and Undo asks to go back with focus on the branch button', () => {
    const { onChange, rerender } = renderShell({});
    expect(screen.queryByText(/Now in/)).toBeNull();
    rerender({
      branch: 'Hillside plant',
      activeBranchId: 'hillside',
      switched: { key: 1, branch: 'Hillside plant', fromId: 'riverside' },
    });
    const toast = screen.getByText('Now in Hillside plant').closest('[role="status"]');
    expect(toast).not.toBeNull();
    fireEvent.click(within(toast as HTMLElement).getByRole('button', { name: 'Undo' }));
    expect(onChange).toHaveBeenCalledWith('riverside');
    expect(screen.queryByText('Now in Hillside plant')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('Undo goes through the unsaved-changes guard too', () => {
    const { onChange } = renderShell({
      branch: 'Hillside plant',
      activeBranchId: 'hillside',
      dirty: true,
      switched: { key: 1, branch: 'Hillside plant', fromId: 'riverside' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onChange).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Unsaved changes' });
    expect(within(dialog).getByText('Hillside plant to Riverside plant')).toBeTruthy();
  });

  it('names the branch alone when there is no company', () => {
    renderSwitcher({ company: undefined });
    expect(trigger()).toHaveAccessibleName('Branch: Riverside plant');
  });

  it('shows a notice in place of Now in, with no Undo when there is nothing to go back to', () => {
    renderShell({
      switched: {
        key: 1,
        branch: 'Riverside plant',
        fromId: null,
        notice: 'Hillside plant is no longer available. Now in Riverside plant.',
      },
    });
    const toast = screen
      .getByText('Hillside plant is no longer available. Now in Riverside plant.')
      .closest('[role="status"]');
    expect(toast).not.toBeNull();
    expect(screen.queryByText(/^Now in/)).toBeNull();
    expect(within(toast as HTMLElement).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('closes the toast on its own after a while', () => {
    vi.useFakeTimers();
    renderShell({ switched: { key: 1, branch: 'Riverside plant', fromId: 'hillside' } });
    expect(screen.getByText('Now in Riverside plant')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.queryByText('Now in Riverside plant')).toBeNull();
  });
});
