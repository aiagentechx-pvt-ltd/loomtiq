import type { WebRoute } from './registry';

const LIST_PATH = 'master-data/items';
const ITEM_VIEW = 'master-data.item.view';
const ITEM_SAVE = 'master-data.item.save';

// registry.ts is at its max-lines limit; these routes are listed here.
// `permission` passes with any action on the screen, so `alsoNeeds` names the exact ones.
export const itemRoutes: readonly WebRoute[] = [
  {
    path: LIST_PATH,
    permission: ITEM_VIEW,
    alsoNeeds: [ITEM_VIEW],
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
    href: LIST_PATH,
    parent: LIST_PATH,
    permission: ITEM_VIEW,
    alsoNeeds: [ITEM_VIEW],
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
    permission: ITEM_SAVE,
    // The template and the list it ends on need the view right.
    alsoNeeds: [ITEM_SAVE, ITEM_VIEW],
    parent: LIST_PATH,
    corporateOnly: true,
    title: {
      moduleKey: 'nav.masterData',
      screenKey: 'item.import.title',
    },
    lazy: () => import('./master-data/item-import-page'),
  },
];

export const orgStructureRoutes: readonly WebRoute[] = [
  {
    path: 'administration/organisation/hierarchy',
    permission: 'master-data.org-unit.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'org-hierarchy' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.hierarchy',
    },
    lazy: () => import('./master-data/hierarchy-page'),
  },
  {
    path: 'administration/organisation/cost-centres',
    permission: 'master-data.cost-centre.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'cost-centres' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'nav.administration.costCentres',
    },
    lazy: () => import('./master-data/cost-centre-page'),
  },
];
