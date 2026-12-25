import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the item routes are listed here.
export const itemRoutes: readonly WebRoute[] = [
  {
    path: 'master-data/items',
    permission: 'master-data.item.view',
    alsoNeeds: ['master-data.item.view'],
    corporateOnly: true,
    nav: { group: 'master-data', link: 'items' },
    title: {
      moduleKey: 'nav.masterData',
      screenKey: 'nav.masterData.items',
    },
    lazy: () => import('./master-data/item-list-page'),
  },
  {
    path: 'master-data/items/*',
    href: 'master-data/items',
    permission: 'master-data.item.view',
    alsoNeeds: ['master-data.item.view'],
    corporateOnly: true,
    title: {
      moduleKey: 'nav.masterData',
      screenKey: 'nav.masterData.items',
    },
    // The path holds the item's id, which says nothing to a reader.
    crumb: (splat) => ({ labelKey: splat === 'new' ? 'item.new' : 'item.edit' }),
    lazy: () => import('./master-data/item-page'),
  },
  {
    path: 'master-data/items/import',
    permission: 'master-data.item.save',
    alsoNeeds: ['master-data.item.save'],
    corporateOnly: true,
    title: {
      moduleKey: 'nav.masterData',
      screenKey: 'item.import.title',
    },
    lazy: () => import('./master-data/item-import-page'),
  },
];
