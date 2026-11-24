import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider, type UiKitProviderProps } from '../provider/ui-provider';
import {
  ChooseBranchPage,
  type ChooseBranchOption,
  type ChooseBranchPageProps,
} from './choose-branch-page';

const priya = { name: 'Priya Nair', code: '104382' };

const four: ChooseBranchOption[] = [
  { id: 'b1001', code: '1001', name: 'Riverside works', division: 'Processing' },
  { id: 'b1002', code: '1002', name: 'Hillside plant', division: 'Assembly' },
  { id: 'b1004', code: '1004', name: 'Northgate assembly plant', division: 'Packing' },
  { id: 'b1007', code: '1007', name: 'Oakdale dyeing unit', division: null },
];

const fourteen: ChooseBranchOption[] = [
  ...four,
  { id: 'b1018', code: '1018', name: 'Northgate processing works', division: 'Processing' },
  ...Array.from({ length: 9 }, (_, index) => ({
    id: `b20${index}`,
    code: `20${index}`,
    name: `Mill ${index}`,
  })),
];

function renderPage(
  props: Partial<ChooseBranchPageProps> = {},
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
) {
  const onOpen = vi.fn();
  const onSignOut = vi.fn();
  const view = render(
    <UiKitProvider colorScheme={colorScheme}>
      <ChooseBranchPage
        employee={priya}
        branches={four}
        onOpen={onOpen}
        onSignOut={onSignOut}
        {...props}
      />
    </UiKitProvider>,
  );
  return { ...view, onOpen, onSignOut };
}

afterEach(cleanup);

describe('ChooseBranchPage', () => {
  it('T04 TC1 opens a branch with one click on its card', async () => {
    const { onOpen } = renderPage();
    expect(screen.getByRole('heading', { name: 'Welcome, Priya' })).toBeTruthy();
    expect(screen.getByText('You can work in 4 branches. Choose one to start.')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Your branches' });
    expect(within(group).getAllByRole('button')).toHaveLength(4);
    const card = within(group).getByRole('button', { name: 'Open Riverside works' });
    expect(card.getAttribute('aria-describedby')).toBeTruthy();
    expect(within(group).getByText('Branch code 1001 · Processing')).toBeTruthy();
    expect(within(group).getByText('Branch code 1007')).toBeTruthy();
    // No search for a short list.
    expect(screen.queryByLabelText('Search by branch name or code')).toBeNull();
    expect(screen.getByText('Employee code 104382')).toBeTruthy();
    await userEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith('b1001', { makeDefault: false });
  });

  it('T04 TC1 opens the focused card with Enter', async () => {
    const { onOpen } = renderPage();
    screen.getByRole('button', { name: 'Open Riverside works' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith('b1001', { makeDefault: false });
  });

  it('T04 TC1 disables every card while a branch opens, and the opening one says so', () => {
    renderPage({ opening: 'b1001' });
    const opening = screen.getByRole('button', { name: 'Opening Riverside works' });
    expect(opening.hasAttribute('disabled')).toBe(true);
    expect(within(opening).getByText('Opening Riverside works')).toBeTruthy();
    for (const name of [/Open Hillside/, /Open Northgate/, /Open Oakdale/]) {
      expect(screen.getByRole('button', { name }).hasAttribute('disabled')).toBe(true);
    }
    expect(screen.getByRole('button', { name: 'Sign out' }).hasAttribute('disabled')).toBe(true);
  });

  it('T04 TC2 opens the chosen branch as the default when the checkbox is ticked', async () => {
    const { onOpen } = renderPage();
    const checkbox = screen.getByRole('checkbox', {
      name: 'Always open the branch I choose after I sign in',
    });
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    await userEvent.click(checkbox);
    await userEvent.click(screen.getByRole('button', { name: 'Open Hillside plant' }));
    expect(onOpen).toHaveBeenCalledWith('b1002', { makeDefault: true });
  });

  it('T04 TC2 has no checkbox when there is one branch', () => {
    renderPage({ branches: four.slice(0, 1) });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('T04 TC4 searches a long list by name or code and counts what is left', async () => {
    renderPage({ branches: fourteen });
    expect(screen.getByText('You can work in 14 branches. Choose one to start.')).toBeTruthy();
    const search = screen.getByLabelText('Search by branch name or code');
    await userEvent.type(search, 'northgate');
    const group = screen.getByRole('group', { name: '2 of 14 branches' });
    expect(within(group).getAllByRole('button')).toHaveLength(2);
    expect(within(group).getByRole('button', { name: 'Open Northgate assembly plant' })).toBeTruthy();
    expect(
      within(group).getByRole('button', { name: 'Open Northgate processing works' }),
    ).toBeTruthy();
    await userEvent.clear(search);
    await userEvent.type(search, '1007');
    expect(within(screen.getByRole('group')).getAllByRole('button')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(within(screen.getByRole('group')).getAllByRole('button')).toHaveLength(14);
  });

  it('T04 TC4 says when the search finds nothing, and clears it', async () => {
    renderPage({ branches: fourteen });
    await userEvent.type(screen.getByLabelText('Search by branch name or code'), 'quarry');
    expect(screen.getByRole('group', { name: '0 of 14 branches' })).toBeTruthy();
    expect(screen.getByText('No branch matches “quarry”')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(within(screen.getByRole('group')).getAllByRole('button')).toHaveLength(14);
  });

  it('T04 TC4 says which branch was taken away, with focus on the message', () => {
    renderPage({
      branches: four.filter((branch) => branch.id !== 'b1002'),
      lost: { name: 'Hillside plant' },
    });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Hillside plant is no longer available');
    expect(alert.parentElement?.contains(document.activeElement)).toBe(true);
    expect(screen.getByText('You can work in 3 branches. Choose one to start.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Hillside/ })).toBeNull();
  });

  it('T04 TC4 says when the last open did not finish, with focus on the message', () => {
    renderPage({ failed: true });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('The branch did not open. Try again.');
    expect(alert.parentElement?.contains(document.activeElement)).toBe(true);
  });

  it('T04 TC2 says why the default was not saved', () => {
    renderPage({ defaultNotSaved: 'The default branch was not saved.' });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('The default branch was not saved.');
    expect(alert.parentElement?.contains(document.activeElement)).toBe(true);
    for (const card of screen.getAllByRole('button', { name: /^Open / })) {
      expect(card.hasAttribute('disabled')).toBe(false);
    }
  });

  it('T04 TC4 signs out from the top bar', async () => {
    const { onSignOut } = renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });

  it.each(['light', 'dark'] as const)('T04 TC5 has no axe violations in %s', async (scheme) => {
    const { container } = renderPage({ branches: fourteen }, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
