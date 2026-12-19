import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the stock movement routes are listed here.
export const movementRoutes: readonly WebRoute[] = [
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
];
