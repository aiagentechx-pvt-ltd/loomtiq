import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import {
  NotificationMenu,
  type NotificationMenuProps,
  type NotificationRow,
} from './notification-menu';

afterEach(cleanup);

const now = '2026-11-24T06:30:00.000Z';
const rows: NotificationRow[] = [
  {
    id: 'n1',
    title: 'Approval needed',
    subject: 'Northwind Packaging',
    at: '2026-11-24T04:22:00.000Z',
    unread: true,
    tone: 'warning',
    openable: true,
  },
  {
    id: 'n2',
    title: 'Ticket resolved',
    subject: 'TKT26/1001/087',
    at: '2026-11-20T04:22:00.000Z',
    unread: false,
    tone: 'info',
    openable: false,
  },
];

function show(props: Partial<NotificationMenuProps> = {}) {
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <NotificationMenu now={now} unread={0} {...props} />
    </UiKitProvider>,
  );
}

const bell = () => screen.getByRole('button', { name: 'Notifications' });
const panel = () => screen.findByRole('dialog', { name: 'Notifications' });

describe('NotificationMenu', () => {
  it.each([
    [0, null],
    [2, '2'],
    [14, '9+'],
  ])('shows %s unread as the badge %s', (unread, shown) => {
    const { container } = render(
      <UiKitProvider>
        <NotificationMenu unread={unread} />
      </UiKitProvider>,
    );
    const count = container.querySelector('.ant-scroll-number');
    if (shown === null) {
      expect(count).toBeNull();
      expect(screen.queryByText(/unread/)).toBeNull();
    } else {
      expect(count?.getAttribute('title')).toBe(String(unread));
      expect(count?.textContent).toContain(shown === '9+' ? '+' : shown);
      expect(screen.getByText(`${unread} unread`)).toBeTruthy();
    }
  });

  it('tells the host when it opens, and lists each row with its title, subject and time', async () => {
    const onOpenChange = vi.fn();
    show({ unread: 1, rows, onOpenChange });
    await userEvent.click(bell());
    const openPanel = await panel();
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(bell().getAttribute('aria-expanded')).toBe('true');
    const row = within(openPanel).getByRole('button', { name: /Approval needed/ });
    expect(row.textContent).toContain('Northwind Packaging');
    expect(row.textContent).toContain('09:52');
    expect(within(row).getByText('Unread')).toBeTruthy();
  });

  it('opens a row through the host and closes the panel', async () => {
    const onOpen = vi.fn();
    show({ unread: 1, rows, onOpen });
    await userEvent.click(bell());
    const openPanel = await panel();
    await userEvent.click(within(openPanel).getByRole('button', { name: /Approval needed/ }));
    expect(onOpen).toHaveBeenCalledWith('n1');
    expect(bell().getAttribute('aria-expanded')).toBe('false');
  });

  it('draws a row the user can no longer open without a link', async () => {
    show({ unread: 1, rows });
    await userEvent.click(bell());
    const openPanel = await panel();
    expect(within(openPanel).queryByRole('button', { name: /Ticket resolved/ })).toBeNull();
    expect(within(openPanel).getByText('TKT26/1001/087')).toBeTruthy();
  });

  it('filters to unread rows, with the unread count on the tab', async () => {
    show({ unread: 1, rows });
    await userEvent.click(bell());
    const openPanel = await panel();
    await userEvent.click(within(openPanel).getByRole('tab', { name: 'Unread (1)' }));
    const active = within(openPanel).getByRole('tabpanel');
    expect(within(active).getByText('Northwind Packaging')).toBeTruthy();
    expect(within(active).queryByText('TKT26/1001/087')).toBeNull();
  });

  it('marks all read, and offers it only when something is unread', async () => {
    const onMarkAllRead = vi.fn();
    show({ unread: 1, rows, onMarkAllRead });
    await userEvent.click(bell());
    await userEvent.click(within(await panel()).getByRole('button', { name: 'Mark all read' }));
    expect(onMarkAllRead).toHaveBeenCalledOnce();
    cleanup();
    show({ unread: 0, rows: [rows[1] as NotificationRow] });
    await userEvent.click(bell());
    expect(within(await panel()).getByRole('button', { name: 'Mark all read' })).toBeDisabled();
  });

  it('says All caught up with no rows', async () => {
    show({ unread: 0, rows: [] });
    await userEvent.click(bell());
    expect(within(await panel()).getByText('All caught up')).toBeTruthy();
  });

  it('says Did not load with Try again after a failed read', async () => {
    const onRetry = vi.fn();
    show({ unread: 3, rows: undefined, failed: true, onRetry });
    await userEvent.click(bell());
    const openPanel = await panel();
    expect(within(openPanel).getByRole('alert').textContent).toContain('Did not load');
    await userEvent.click(within(openPanel).getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('opens by keyboard, takes focus, reaches a row with Tab and gives focus back on Escape', async () => {
    show({ unread: 1, rows });
    bell().focus();
    await userEvent.keyboard('{Enter}');
    const openPanel = await panel();
    await waitFor(() => expect(openPanel).toHaveFocus());
    const row = within(openPanel).getByRole('button', { name: /Approval needed/ });
    for (let step = 0; step < 6 && document.activeElement !== row; step += 1) {
      await userEvent.tab();
    }
    expect(row).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(bell()).toHaveFocus());
    expect(bell().getAttribute('aria-expanded')).toBe('false');
  });

  it.each(['light', 'dark'] as const)(
    '#776 TC4 names the tablist of the open panel in %s',
    async (scheme) => {
      render(
        <UiKitProvider colorScheme={scheme} timeZone="Asia/Kolkata">
          <NotificationMenu now={now} unread={1} rows={rows} />
        </UiKitProvider>,
      );
      await userEvent.click(bell());
      const openPanel = await panel();
      expect(within(openPanel).getByRole('tablist', { name: 'Notifications' })).toContainElement(
        within(openPanel).getByRole('tab', { name: 'All' }),
      );
      const results = await axe.run(openPanel, { resultTypes: ['violations', 'incomplete'] });
      expect(results.violations).toEqual([]);
      expect(results.incomplete.map((rule) => rule.id)).not.toContain('aria-prohibited-attr');
    },
  );
});
