import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../i18n/en';
import { UiKitProvider } from '../../provider/ui-provider';
import { TabsBar, type OpenScreen } from './tabs-bar';

afterEach(cleanup);

const screens: OpenScreen[] = [
  { key: 'my-home', labelKey: 'nav.home', pinned: true },
  { key: 'suppliers', labelKey: 'nav.masterData.suppliers' },
  { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
];

function bar(props: Partial<Parameters<typeof TabsBar>[0]> = {}) {
  return (
    <UiKitProvider>
      <TabsBar
        screens={screens}
        selectedKey="suppliers"
        onPick={() => undefined}
        onClose={() => undefined}
        {...props}
      />
    </UiKitProvider>
  );
}

describe('TabsBar', () => {
  it('KIT-12f the current tab takes the button weight like every other tab', () => {
    render(bar());
    const current = screen.getByRole('button', { name: en['nav.masterData.suppliers'] });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(current.style.fontWeight).toBe('');
  });

  it('is a named navigation landmark listing every open screen', () => {
    render(bar());
    const nav = screen.getByRole('navigation', { name: en['shell.tabs.label'] });
    const items = within(nav).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(nav).getByRole('button', { name: en['nav.home'] })).toBeTruthy();
  });

  it('marks only the current screen', () => {
    render(bar());
    const current = screen.getByRole('button', { name: en['nav.masterData.suppliers'] });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(
      screen
        .getByRole('button', { name: en['nav.purchasing.orders'] })
        .hasAttribute('aria-current'),
    ).toBe(false);
  });

  it('picks a screen on click and on Enter', async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    render(bar({ onPick }));
    await user.click(screen.getByRole('button', { name: en['nav.purchasing.orders'] }));
    expect(onPick).toHaveBeenLastCalledWith('purchase-orders');
    screen.getByRole('button', { name: en['nav.home'] }).focus();
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenLastCalledWith('my-home');
  });

  it('gives every screen but My Home a close button with its own name', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(bar({ onClose }));
    expect(
      screen.queryByRole('button', {
        name: en['shell.tabs.close'].replace('{name}', en['nav.home']),
      }),
    ).toBeNull();
    const close = screen.getByRole('button', {
      name: `Close ${en['nav.purchasing.orders']}`,
    });
    await user.click(close);
    expect(onClose).toHaveBeenCalledWith('purchase-orders');
    expect(screen.getAllByRole('button', { name: /^Close / })).toHaveLength(2);
  });

  it('reaches every tab and close button with Tab alone', async () => {
    const user = userEvent.setup();
    render(bar());
    const order: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      await user.tab();
      order.push(
        document.activeElement?.getAttribute('aria-label') ??
          document.activeElement?.textContent ??
          '',
      );
    }
    expect(order).toEqual([
      en['nav.home'],
      en['nav.masterData.suppliers'],
      `Close ${en['nav.masterData.suppliers']}`,
      en['nav.purchasing.orders'],
      `Close ${en['nav.purchasing.orders']}`,
    ]);
  });

  it('moves focus to the next tab after a close, else the previous', async () => {
    const user = userEvent.setup();
    function Host() {
      const [list, setList] = useState(screens);
      return bar({
        screens: list,
        onClose: (key) => setList((current) => current.filter((entry) => entry.key !== key)),
      });
    }
    render(<Host />);
    await user.click(
      screen.getByRole('button', { name: `Close ${en['nav.masterData.suppliers']}` }),
    );
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: en['nav.purchasing.orders'] }),
    );
    await user.click(screen.getByRole('button', { name: `Close ${en['nav.purchasing.orders']}` }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: en['nav.home'] }));
  });
});
