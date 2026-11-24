import { describe, expect, it } from 'vitest';
import type { NavGroup } from '../nav-types';
import { deriveNav } from './nav-model';

const groups: NavGroup[] = [
  {
    key: 'sales',
    labelKey: 'nav.sales',
    links: [],
    sections: [
      {
        key: 'orders',
        labelKey: 'nav.sales.orders',
        links: [{ key: 'sales-orders', labelKey: 'nav.sales.orders' }],
      },
      {
        key: 'buying',
        labelKey: 'nav.purchasing.orders',
        links: [
          { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
          { key: 'stock', labelKey: 'nav.inventory.stock' },
        ],
      },
    ],
  },
  {
    key: 'master-data',
    labelKey: 'nav.masterData',
    links: [
      { key: 'organisation', labelKey: 'nav.masterData.organisation' },
      { key: 'companies', labelKey: 'nav.masterData.companies' },
    ],
  },
  { key: 'empty', labelKey: 'nav.quality', links: [] },
  { key: 'empty-sections', labelKey: 'nav.processing', links: [], sections: [] },
  {
    key: 'finance',
    labelKey: 'nav.finance',
    flag: 'finance',
    links: [{ key: 'finance-home', labelKey: 'nav.finance.home' }],
  },
];

const keys = (items: { key: string }[]) => items.map((item) => item.key);

describe('deriveNav', () => {
  it('hides a group whose flag is off and keeps it when the flag is on or absent', () => {
    expect(keys(deriveNav(groups, { finance: false }).modules)).not.toContain('finance');
    expect(keys(deriveNav(groups, { finance: true }).modules)).toContain('finance');
    expect(keys(deriveNav(groups, {}).modules)).toContain('finance');
  });

  it('hides a group with no links, in its links or in its sections', () => {
    const modules = keys(deriveNav(groups, {}).modules);
    expect(modules).not.toContain('empty');
    expect(modules).not.toContain('empty-sections');
    expect(modules).toContain('sales');
  });

  it('gives a module without sections no sections and its links as flat screens', () => {
    const nav = deriveNav(groups, {}, 'companies');
    expect(nav.module?.key).toBe('master-data');
    expect(nav.sections).toEqual([]);
    expect(nav.selectedSection).toBeUndefined();
    expect(keys(nav.screens)).toEqual(['organisation', 'companies']);
  });

  it('selects the section that holds the selected screen and lists its links', () => {
    const nav = deriveNav(groups, {}, 'stock');
    expect(nav.module?.key).toBe('sales');
    expect(keys(nav.sections)).toEqual(['orders', 'buying']);
    expect(nav.selectedSection).toBe('buying');
    expect(keys(nav.screens)).toEqual(['purchase-orders', 'stock']);
  });

  it('falls back to the first module and its first section for an unknown key', () => {
    for (const selected of ['no-such-screen', undefined]) {
      const nav = deriveNav(groups, {}, selected);
      expect(nav.module?.key).toBe('sales');
      expect(nav.selectedSection).toBe('orders');
      expect(keys(nav.screens)).toEqual(['sales-orders']);
    }
  });

  it('gives nothing when no group is visible', () => {
    const nav = deriveNav([groups[2] as NavGroup], {});
    expect(nav).toEqual({ modules: [], module: undefined, sections: [], screens: [] });
  });
});
