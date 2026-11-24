import { describe, expect, it } from 'vitest';
import { en, type MessageKey } from '../../i18n/en';
import type { NavGroup } from '../nav-types';
import { searchScreens } from './screen-search';

const label = (key: MessageKey) => en[key];

const groups: NavGroup[] = [
  {
    key: 'master-data',
    labelKey: 'nav.masterData',
    links: [
      { key: 'branches', labelKey: 'nav.masterData.branches' },
      { key: 'items', labelKey: 'nav.masterData.items' },
    ],
  },
  {
    key: 'administration',
    labelKey: 'nav.administration',
    links: [
      { key: 'users', labelKey: 'nav.administration.users' },
      { key: 'roles', labelKey: 'nav.administration.roles' },
    ],
  },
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
    ],
  },
  {
    key: 'finance',
    labelKey: 'nav.finance',
    flag: 'finance',
    links: [{ key: 'finance-home', labelKey: 'nav.finance.home' }],
  },
];

const keys = (query: string, flags: Record<string, boolean> = {}) =>
  searchScreens(groups, flags, query, label).map((match) => match.key);

describe('searchScreens', () => {
  it('returns every shown screen, in navigation order, for an empty query', () => {
    expect(keys('')).toEqual([
      'branches',
      'items',
      'users',
      'roles',
      'sales-orders',
      'finance-home',
    ]);
    expect(keys('   ')).toEqual(keys(''));
  });

  it("matches a screen's name, ignoring case and surrounding spaces", () => {
    expect(keys('  USERS ')).toEqual(['users']);
  });

  it("matches a module's name and returns each of its screens, sections included", () => {
    expect(keys('administration')).toEqual(['users', 'roles']);
    expect(keys(en['nav.sales'])).toContain('sales-orders');
  });

  it('puts screens matched by name before screens matched only by their module', () => {
    // "Purchasing" holds Branches; "Purchase orders" sits in a later module.
    const mixed: NavGroup[] = [
      {
        key: 'purchasing',
        labelKey: 'nav.purchasing',
        links: [{ key: 'branches', labelKey: 'nav.masterData.branches' }],
      },
      {
        key: 'administration',
        labelKey: 'nav.administration',
        links: [{ key: 'purchase-orders', labelKey: 'nav.purchasing.orders' }],
      },
    ];
    expect(searchScreens(mixed, {}, 'purchas', label).map((match) => match.key)).toEqual([
      'purchase-orders',
      'branches',
    ]);
  });

  it('carries the module of each screen', () => {
    expect(searchScreens(groups, {}, 'roles', label)).toEqual([
      {
        key: 'roles',
        labelKey: 'nav.administration.roles',
        moduleKey: 'administration',
        moduleLabelKey: 'nav.administration',
      },
    ]);
  });

  it('leaves out a module whose flag is off', () => {
    expect(keys('', { finance: false })).not.toContain('finance-home');
  });

  it('returns nothing when no screen or module matches', () => {
    expect(keys('zzz-nothing')).toEqual([]);
  });
});
