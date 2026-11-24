import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../../provider/ui-provider';
import { RecentBody, type RecentRow } from './recent';

afterEach(cleanup);

const now = '2026-11-24T06:30:00.000Z';
const rows: RecentRow[] = [
  {
    key: '/access/users/E-104382',
    kind: 'record',
    label: 'E-104382',
    detail: 'Users',
    at: '2026-11-24T04:22:00.000Z',
    href: '/access/users/E-104382',
  },
  {
    key: '/access/roles',
    kind: 'screen',
    label: 'Roles',
    at: '2026-11-23T04:22:00.000Z',
    href: '/access/roles',
  },
];

function show(items: readonly RecentRow[], onOpen = vi.fn()) {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <RecentBody items={items} now={now} onOpen={onOpen} />
    </UiKitProvider>,
  );
  return onOpen;
}

describe('RecentBody', () => {
  it('lists each item as a link with its name, what it is and when it was opened', () => {
    show(rows);
    const record = screen.getByRole('link', { name: 'E-104382 Users 09:52' });
    expect(record.getAttribute('href')).toBe('/access/users/E-104382');
    expect(record.textContent).toContain('Users');
    expect(record.textContent).toContain('09:52');
    expect(screen.getByRole('link', { name: /Roles/ }).textContent).toContain('Mon');
  });

  it('opens an item through the host, not a page load', async () => {
    const onOpen = show(rows);
    await userEvent.click(screen.getByRole('link', { name: /Roles/ }));
    expect(onOpen).toHaveBeenCalledWith('/access/roles');
  });

  it('leaves a modified click to the browser, so it can open a new tab', async () => {
    const onOpen = show(rows);
    const user = userEvent.setup();
    await user.keyboard('{Control>}');
    await user.click(screen.getByRole('link', { name: /Roles/ }));
    await user.keyboard('{/Control}');
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('shows five items a page and steps through the rest with previous and next', async () => {
    const many: RecentRow[] = Array.from({ length: 12 }, (_, index) => ({
      key: `/screen/${index}`,
      kind: 'screen',
      label: `Screen ${index + 1}`,
      at: '2026-11-24T04:22:00.000Z',
      href: `/screen/${index}`,
    }));
    show(many);
    const user = userEvent.setup();
    const previous = screen.getByRole('button', { name: 'Previous page' });
    const next = screen.getByRole('button', { name: 'Next page' });
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(screen.getByText('1–5 of 12')).toBeTruthy();
    expect(previous.hasAttribute('disabled')).toBe(true);

    await user.click(next);
    await user.click(next);
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getByRole('link', { name: /Screen 11/ })).toBeTruthy();
    expect(screen.getByText('11–12 of 12')).toBeTruthy();
    expect(next.hasAttribute('disabled')).toBe(true);

    await user.click(previous);
    expect(screen.getByRole('link', { name: /Screen 6/ })).toBeTruthy();
  });

  it('draws no pager when every item fits on one page', () => {
    show(rows);
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  });

  it('says "Nothing yet" with no items', () => {
    show([]);
    expect(screen.getByText('Nothing yet')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
