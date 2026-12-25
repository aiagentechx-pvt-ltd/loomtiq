import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; these inventory routes are listed here.
export const inventoryRoutes: readonly WebRoute[] = [
  {
    path: 'inventory/stock-health',
    permission: 'inventory.stock.view',
    nav: { group: 'inventory', link: 'stock-health' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.stockHealth',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/stock-health-page'),
  },
  {
    path: 'inventory/movements',
    permission: 'inventory.ledger.view',
    nav: { group: 'inventory', link: 'movements' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.movements',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/movements-page'),
  },
  {
    path: 'inventory/movement/*',
    href: 'inventory/movement',
    permission: 'inventory.ledger.view',
    parent: 'inventory/movements',
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.movement',
    },
    ownsFrame: true,
    lazy: () => import('./inventory/movement-page'),
  },
  {
    path: 'inventory/place-rules',
    permission: 'inventory.place-rule.view',
    nav: { group: 'inventory', link: 'place-rules' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.placeRules',
    },
    lazy: () => import('./inventory/place-rules-page'),
  },
];
