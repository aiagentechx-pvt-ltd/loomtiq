import { describe, expect, it } from 'vitest';
import { webRoutes, type WebRoute } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import type { RecentItem } from '../session/recent';
import { recentFor, recentRows } from './recent-view';

const branchesGrant = { module: 'master-data', menu: 'branch', actions: ['view'] };
const organisationGrant = { module: 'master-data', menu: 'organisation', actions: ['view'] };

function menu(
  menus: MenuResponse['menus'],
  level: 'corporate' | 'branch' = 'branch',
): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: level === 'corporate' ? { level } : { level, branchId: 'branch-a' },
    branches: ['branch-a', 'branch-b'],
    menus,
    accessExpiresAt: null,
  };
}

function route(link: string): WebRoute {
  const found = webRoutes.find((candidate) => candidate.nav?.link === link);
  if (!found) {
    throw new Error(`no route ${link}`);
  }
  return found;
}

const at = '2026-11-24T04:22:00.000Z';
const screenItem: RecentItem = {
  path: '/master-data/organisation/branches',
  link: 'branches',
  label: null,
  branchId: null,
  at,
};
const recordItem: RecentItem = {
  path: '/master-data/organisation/branches/CMB',
  link: 'branches',
  label: 'CMB',
  branchId: 'branch-a',
  at,
};

describe('recentFor', () => {
  it('records a screen by its nav path', () => {
    expect(recentFor(route('branches'), undefined, '/master-data/organisation/branches/')).toEqual({
      path: '/master-data/organisation/branches',
      link: 'branches',
      label: null,
      branchId: null,
    });
  });

  it('records a record by its own path, named by its last part, with no branch', () => {
    expect(
      recentFor(route('branches'), 'CMB North', '/master-data/organisation/branches/CMB%20North'),
    ).toEqual({
      path: '/master-data/organisation/branches/CMB%20North',
      link: 'branches',
      label: 'CMB North',
      branchId: null,
    });
  });

  it('takes a name with a percent sign as it is', () => {
    expect(recentFor(route('branches'), 'A%B', '/x/A%25B')?.label).toBe('A%B');
  });

  it('does not record a new, unsaved record', () => {
    expect(
      recentFor(route('branches'), 'new', '/master-data/organisation/branches/new'),
    ).toBeNull();
  });
});

describe('recentRows', () => {
  it('draws a screen by its name and a record by its name and its screen', () => {
    expect(recentRows([recordItem, screenItem], menu([branchesGrant]), webRoutes)).toEqual([
      {
        key: recordItem.path,
        kind: 'record',
        label: 'CMB',
        detail: 'Branches',
        at,
        href: recordItem.path,
      },
      { key: screenItem.path, kind: 'screen', label: 'Branches', at, href: screenItem.path },
    ]);
  });

  it('hides a screen the user lost access to', () => {
    expect(recentRows([recordItem, screenItem], menu([]), webRoutes)).toEqual([]);
  });

  it('hides a screen the assignment level does not see', () => {
    const organisation: RecentItem = {
      path: '/master-data/organisation',
      link: 'organisation',
      label: null,
      branchId: null,
      at,
    };
    expect(recentRows([organisation], menu([organisationGrant]), webRoutes)).toEqual([]);
    expect(
      recentRows([organisation], menu([organisationGrant], 'corporate'), webRoutes),
    ).toHaveLength(1);
  });

  it('hides a record of another branch, and keeps one with no branch', () => {
    const elsewhere = { ...recordItem, branchId: 'branch-b' };
    const anywhere = { ...recordItem, path: `${recordItem.path}-2`, branchId: null };
    const rows = recentRows([elsewhere, anywhere], menu([branchesGrant]), webRoutes);
    expect(rows.map((row) => row.key)).toEqual([anywhere.path]);
  });

  it('hides an item whose screen is no longer in the app', () => {
    expect(recentRows([{ ...screenItem, link: 'gone' }], menu([branchesGrant]), webRoutes)).toEqual(
      [],
    );
  });
});

describe('SP-T04 step pages', () => {
  const receiving = webRoutes.find((candidate) => candidate.path === 'purchasing/receiving/*');

  it('SP-T04 TC5 records nothing when a step page opens', () => {
    expect(receiving).toBeDefined();
    if (!receiving) {
      return;
    }
    expect(recentFor(receiving, 'ER-1', '/purchasing/receiving/ER-1')).toBeNull();
  });

  it('SP-T04 TC5 hides a stored link to a step page', () => {
    const stored: RecentItem = { ...screenItem, link: 'receiving' };
    expect(recentRows([stored], menu([branchesGrant]), webRoutes)).toEqual([]);
  });
});
