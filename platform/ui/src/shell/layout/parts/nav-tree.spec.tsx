import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../../../provider/ui-provider';
import { en } from '../../../i18n/en';
import type { NavGroup } from '../../nav-types';
import { deriveNav } from '../nav-model';
import { NavTree } from './nav-tree';

afterEach(cleanup);

const navigation: NavGroup[] = [
  {
    key: 'sales',
    labelKey: 'nav.sales',
    links: [{ key: 'sales-orders', labelKey: 'nav.sales.orders' }],
  },
  {
    key: 'purchasing',
    labelKey: 'nav.purchasing',
    links: [{ key: 'purchase-orders', labelKey: 'nav.purchasing.orders' }],
  },
  {
    key: 'inventory',
    labelKey: 'nav.inventory',
    links: [{ key: 'stock', labelKey: 'nav.inventory.stock' }],
  },
];

function tree(selectedKey: string) {
  return (
    <UiKitProvider>
      <NavTree
        nav={deriveNav(navigation, {}, selectedKey)}
        selectedKey={selectedKey}
        onPick={() => undefined}
      />
    </UiKitProvider>
  );
}

const branch = (name: string) => screen.getByRole('menuitem', { name });
const open = () =>
  navigation
    .map((group) => group.key)
    .filter((_key, index) => {
      const names = ['Sales', en['nav.purchasing'], 'Inventory'];
      return branch(names[index] as string).getAttribute('aria-expanded') === 'true';
    });

describe('NavTree', () => {
  it('starts with only the current module open', () => {
    render(tree('purchase-orders'));
    expect(open()).toEqual(['purchasing']);
  });

  it('#771 TC3 draws the current module and screen at the label weight', () => {
    render(tree('purchase-orders'));
    for (const name of [en['nav.purchasing'], en['nav.purchasing.orders']]) {
      expect(screen.getByText(name).style.fontWeight).toBe('var(--lq-font-weight-label)');
    }
  });

  it('keeps one module open: opening another closes the one that was open', () => {
    render(tree('purchase-orders'));
    fireEvent.click(branch('Inventory'));
    expect(open()).toEqual(['inventory']);
    fireEvent.click(branch('Sales'));
    expect(open()).toEqual(['sales']);
  });

  it('closes the open module when it is pressed again', () => {
    render(tree('purchase-orders'));
    fireEvent.click(branch(en['nav.purchasing']));
    expect(open()).toEqual([]);
  });

  it('opens the module the selection moves to, in place of the open one', () => {
    const { rerender } = render(tree('purchase-orders'));
    fireEvent.click(branch('Inventory'));
    rerender(tree('sales-orders'));
    expect(open()).toEqual(['sales']);
  });

  it('marks the current screen', () => {
    render(tree('purchase-orders'));
    expect(screen.getByRole('menuitem', { name: 'Purchase orders' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
