import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { AppShell, type ScopeSwitcherProps, type YearSwitcherProps } from './shell';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const years = [
  { id: 'fy27', label: 'FY 2026–27' },
  { id: 'fy26', label: 'FY 2025–26', closed: true },
  { id: 'fy25', label: 'FY 2024–25', closed: true },
];

const shell = {
  products: [{ id: 'loomtiq', labelKey: 'shell.product.loomtiq' as const, current: true }],
  notifications: { unread: 0, rows: [] },
  userName: 'Priya Nair',
  userRole: '',
  screenKey: 'nav.home' as const,
  moduleKey: 'nav.home' as const,
};

const scope: ScopeSwitcherProps = { branch: 'Riverside plant', activeBranchId: 'riverside' };

function renderShell(
  year: Partial<YearSwitcherProps> = {},
  page: Partial<ScopeSwitcherProps> = {},
) {
  const onChange = vi.fn();
  const tree = (next: Partial<YearSwitcherProps>) => (
    <UiKitProvider>
      <AppShell
        {...shell}
        scope={{ ...scope, ...page }}
        year={{ years, currentId: 'fy27', onChange, ...next }}
      >
        <p>page-content</p>
      </AppShell>
    </UiKitProvider>
  );
  const view = render(tree(year));
  return { onChange, rerender: (next: Partial<YearSwitcherProps>) => view.rerender(tree(next)) };
}

const chip = () => screen.getByRole('button', { name: /^Financial year: / });

function openYearMenu() {
  fireEvent.mouseDown(chip());
  fireEvent.click(chip());
  return screen.getByRole('menu', { name: 'Change financial year' });
}

describe('Change financial year menu', () => {
  it('lists each year with its state, the current one checked', () => {
    renderShell();
    expect(chip()).toHaveAccessibleName('Financial year: FY 2026–27');
    expect(chip()).toHaveAttribute('aria-haspopup', 'menu');
    const menu = openYearMenu();
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveAttribute('aria-checked', 'true');
    expect(items[0]).toHaveTextContent('FY 2026–27');
    expect(items[0]).toHaveTextContent('Open');
    expect(items[1]).toHaveAttribute('aria-checked', 'false');
    expect(items[1]).toHaveTextContent('Closed');
  });

  it('shows a single year as a chip with no chevron and no menu', () => {
    renderShell({ years: [{ id: 'fy27', label: 'FY 2026–27' }] });
    expect(screen.queryByRole('button', { name: /^Financial year: / })).toBeNull();
    expect(screen.getByLabelText('Financial year: FY 2026–27')).toHaveTextContent('FY 2026–27');
  });

  it('switches a clean page at once', () => {
    const { onChange } = renderShell();
    openYearMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /FY 2025–26/ }));
    expect(onChange).toHaveBeenCalledWith('fy26');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does nothing when the current year is chosen again', () => {
    const { onChange } = renderShell();
    openYearMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /FY 2026–27/ }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('asks first on a dirty page, naming both years, and Stay here keeps the year', async () => {
    const { onChange } = renderShell({}, { dirty: true, onSaveDirty: vi.fn() });
    openYearMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /FY 2025–26/ }));
    expect(onChange).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Unsaved changes' });
    expect(within(dialog).getByText('FY 2026–27 to FY 2025–26')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save and switch' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay here' }));
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(chip()).toHaveFocus());
  });

  it('Discard changes switches the year', () => {
    const { onChange } = renderShell({}, { dirty: true });
    openYearMenu();
    fireEvent.click(screen.getByRole('menuitemradio', { name: /FY 2025–26/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(onChange).toHaveBeenCalledWith('fy26');
  });

  it('marks a closed year as view only on the chip', () => {
    renderShell({ currentId: 'fy26' });
    expect(chip()).toHaveAccessibleName('Financial year: FY 2025–26, view only');
    expect(chip()).toHaveTextContent('FY 2025–26 · View only');
  });
});

describe('Year switched and moved', () => {
  it('says Now in the year, and Undo goes back with focus on the chip', () => {
    const { onChange } = renderShell({
      currentId: 'fy26',
      switched: { key: 1, year: 'FY 2025–26', fromId: 'fy27' },
    });
    const toast = screen.getByText('Now in FY 2025–26').closest('[role="status"]');
    expect(toast).not.toBeNull();
    fireEvent.click(within(toast as HTMLElement).getByRole('button', { name: 'Undo' }));
    expect(onChange).toHaveBeenCalledWith('fy27');
    expect(screen.queryByText('Now in FY 2025–26')).toBeNull();
    expect(chip()).toHaveFocus();
  });

  it('says the held year closed and where the tab is now, with no Undo', () => {
    renderShell({
      switched: {
        key: 1,
        year: 'FY 2026–27',
        fromId: null,
        notice: 'FY 2025–26 closed. Now in FY 2026–27',
      },
    });
    const toast = screen
      .getByText('FY 2025–26 closed. Now in FY 2026–27')
      .closest('[role="status"]');
    expect(toast).not.toBeNull();
    expect(within(toast as HTMLElement).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('closes the toast on its own after a while', () => {
    vi.useFakeTimers();
    renderShell({ switched: { key: 1, year: 'FY 2026–27', fromId: 'fy26' } });
    expect(screen.getByText('Now in FY 2026–27')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.queryByText('Now in FY 2026–27')).toBeNull();
  });
});

describe('No years', () => {
  it('draws no chip without a year', () => {
    render(
      <UiKitProvider>
        <AppShell {...shell} scope={scope} />
      </UiKitProvider>,
    );
    expect(screen.queryByLabelText(/^Financial year/)).toBeNull();
  });
});
