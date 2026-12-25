import { webRoutes, type WebRoute } from '../modules/registry';
import { crumbsFor, pageTitleKey } from './breadcrumbs';

function byLink(link: string): WebRoute {
  const route = webRoutes.find((item) => item.nav?.link === link);
  if (!route) {
    throw new Error(`no route ${link}`);
  }
  return route;
}

const everything = () => true;

describe('crumbsFor', () => {
  it('gives the organisation screen its module and itself', () => {
    expect(crumbsFor(byLink('organisation'), webRoutes, everything, undefined)).toEqual([
      { labelKey: 'nav.masterData' },
      { labelKey: 'nav.masterData.organisation' },
    ]);
  });

  it('links a list to the screen whose path holds it', () => {
    expect(crumbsFor(byLink('branches'), webRoutes, everything, '')).toEqual([
      { labelKey: 'nav.masterData' },
      { labelKey: 'nav.masterData.organisation', href: '/master-data/organisation' },
      { labelKey: 'branch.title' },
    ]);
  });

  it('links back to the list from a record, and names the record', () => {
    expect(crumbsFor(byLink('companies'), webRoutes, everything, 'METALS%2F1')).toEqual([
      { labelKey: 'nav.masterData' },
      { labelKey: 'nav.masterData.organisation', href: '/master-data/organisation' },
      { labelKey: 'company.title', href: '/master-data/organisation/companies' },
      { label: 'METALS/1' },
    ]);
  });

  it('names only parents that are registered routes', () => {
    const paths = new Set(webRoutes.map((item) => item.path));
    const unknown = webRoutes.filter((item) => item.parent && !paths.has(item.parent));
    expect(unknown.map((item) => item.path)).toEqual([]);
  });

  it('names a new record with the route create crumb', () => {
    expect(crumbsFor(byLink('branches'), webRoutes, everything, 'new').at(-1)).toEqual({
      labelKey: 'branch.new',
    });
  });

  it('names a new record with the create crumb, not the URL segment', () => {
    expect(crumbsFor(byLink('companies'), webRoutes, everything, 'new').at(-1)).toEqual({
      labelKey: 'company.new',
    });
  });

  it('shows a parent the user may not open as text', () => {
    const crumbs = crumbsFor(
      byLink('companies'),
      webRoutes,
      (route) => route.nav?.link !== 'organisation',
      undefined,
    );
    expect(crumbs[1]).toEqual({ labelKey: 'nav.masterData.organisation' });
  });

  it('#1474 names a list and its records, two routes of one path, only once', () => {
    const importRoute = webRoutes.find((route) => route.path === 'master-data/items/import');

    expect(crumbsFor(importRoute, webRoutes, everything, undefined)).toEqual([
      { labelKey: 'nav.masterData' },
      { labelKey: 'nav.masterData.items', href: '/master-data/items' },
      { labelKey: 'item.import.title' },
    ]);
  });

  it('#1474 names the list once above a record of the same path', () => {
    const itemRoute = webRoutes.find((route) => route.path === 'master-data/items/*');

    expect(crumbsFor(itemRoute, webRoutes, everything, 'new')).toEqual([
      { labelKey: 'nav.masterData' },
      { labelKey: 'nav.masterData.items', href: '/master-data/items' },
      { labelKey: 'item.new' },
    ]);
  });

  it('draws nothing for a page outside the registry', () => {
    expect(crumbsFor(undefined, webRoutes, everything, undefined)).toEqual([]);
  });
});

describe('pageTitleKey', () => {
  it('titles a new record with the route create label', () => {
    expect(pageTitleKey(byLink('branches'), 'branch.title', 'new')).toBe('branch.new');
    expect(pageTitleKey(byLink('companies'), 'company.title', 'new')).toBe('company.new');
  });

  it('keeps the screen title on the list and on an open record', () => {
    const title = 'company.title';
    expect(pageTitleKey(byLink('companies'), title, '')).toBe(title);
    expect(pageTitleKey(byLink('companies'), title, 'METALS%2F1')).toBe(title);
  });

  it('keeps the screen title for a route without a create label', () => {
    expect(pageTitleKey(byLink('org-hierarchy'), 'nav.administration.hierarchy', 'new')).toBe(
      'nav.administration.hierarchy',
    );
  });
});
