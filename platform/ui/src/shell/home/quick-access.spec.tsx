import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../../provider/ui-provider';
import { QuickAccess, type QuickAccessItem } from './quick-access';

afterEach(cleanup);

const branches: QuickAccessItem = {
  key: 'master-data.branch',
  labelKey: 'nav.masterData.branches',
  iconKey: 'master-data',
};
const employees: QuickAccessItem = {
  key: 'workforce.employee',
  labelKey: 'nav.workforce.employees',
  iconKey: 'workforce',
};
const users: QuickAccessItem = {
  key: 'access.users',
  labelKey: 'nav.administration.users',
  iconKey: 'administration',
};

function draw(placed: QuickAccessItem[], limit = 12) {
  const onOpen = vi.fn();
  const onChange = vi.fn();
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <QuickAccess
        placed={placed}
        available={[branches, employees, users]}
        limit={limit}
        onOpen={onOpen}
        onChange={onChange}
      />
    </UiKitProvider>,
  );
  return { onOpen, onChange };
}

describe('QuickAccess', () => {
  it('opens a screen from its tile', async () => {
    const { onOpen } = draw([branches, employees]);
    const tiles = within(screen.getByRole('list', { name: 'Quick access' }));
    expect(tiles.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Branches',
      'Employees',
      'Add',
    ]);
    await userEvent.click(tiles.getByRole('button', { name: 'Employees' }));
    expect(onOpen).toHaveBeenCalledWith('workforce.employee');
  });

  it("fills each module's icon well with its own vivid colour", () => {
    draw([branches, employees]);
    const well = (name: string) =>
      screen.getByRole('button', { name }).querySelector<HTMLElement>('.lq-quick-well');
    expect(well('Branches')?.style.background).toBe('var(--lq-avatar-1)');
    expect(well('Employees')?.style.background).toBe('var(--lq-avatar-2)');
    expect(well('Branches')?.style.color).toBe('var(--lq-avatar-text)');
  });

  it('#507 TC1 draws the plug of the Connectors module, not the first letter of its screen', () => {
    draw([{ key: 'connectors.hub', labelKey: 'integration.hub.crumb', iconKey: 'connectors' }]);
    const tile = screen.getByRole('button', { name: 'Hub' });
    expect(tile.querySelector('.lq-quick-well svg')).toBeInTheDocument();
    expect(tile).toHaveTextContent(/^Hub$/);
  });

  it('shows only the Add tile when nothing is placed', () => {
    draw([]);
    const tiles = within(screen.getByRole('list', { name: 'Quick access' }));
    expect(tiles.getAllByRole('button').map((b) => b.textContent)).toEqual(['Add']);
  });

  it('adds a screen from the panel, appended after the placed ones', async () => {
    const { onChange } = draw([branches]);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    const panel = await screen.findByRole('dialog');
    expect(within(panel).queryByRole('button', { name: 'Add Branches' })).toBeNull();
    await userEvent.click(within(panel).getByRole('button', { name: 'Add Users' }));
    expect(onChange).toHaveBeenCalledWith(['master-data.branch', 'access.users']);
  });

  it('removes a screen from the panel', async () => {
    const { onChange } = draw([branches, employees]);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    const panel = await screen.findByRole('dialog');
    await userEvent.click(within(panel).getByRole('button', { name: 'Remove Branches' }));
    expect(onChange).toHaveBeenCalledWith(['workforce.employee']);
  });

  it('filters the panel by the search and says when nothing matches', async () => {
    draw([]);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    const panel = await screen.findByRole('dialog');
    await userEvent.type(within(panel).getByLabelText('Search screens'), 'emp');
    expect(within(panel).getByRole('button', { name: 'Add Employees' })).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: 'Add Users' })).toBeNull();
    await userEvent.clear(within(panel).getByLabelText('Search screens'));
    await userEvent.type(within(panel).getByLabelText('Search screens'), 'zzz');
    expect(within(panel).getByText('No match')).toBeTruthy();
  });

  it('disables adding at the limit but still allows removing', async () => {
    draw([branches], 1);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    const panel = await screen.findByRole('dialog');
    expect(
      (within(panel).getByRole('button', { name: 'Add Users' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (within(panel).getByRole('button', { name: 'Remove Branches' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});
