import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the shipping routes are listed here.

/** The gate-out screen sits in the Warehouse group, next to Gate entry. */
export const gateOutRoutes: readonly WebRoute[] = [
  {
    path: 'shipping/gate-out',
    permission: 'shipping.gate-out.save',
    nav: { group: 'purchasing', link: 'gate-out' },
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'nav.purchasing.gateOut',
    },
    ownsFrame: true,
    lazy: () => import('./shipping/gate-out-page'),
  },
];

export const shippingRoutes: readonly WebRoute[] = [
  {
    path: 'inventory/finished-goods',
    permission: 'inventory.production.save',
    nav: { group: 'inventory', link: 'finished-goods' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.finishedGoods',
    },
    lazy: () => import('./inventory/finished-goods-page'),
  },
  {
    path: 'shipping/dispatches',
    permission: 'shipping.dispatch.view',
    nav: { group: 'inventory', link: 'dispatches' },
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'nav.inventory.dispatches',
    },
    ownsFrame: true,
    lazy: () => import('./shipping/dispatches-page'),
  },
  {
    path: 'shipping/dispatches/*',
    href: 'shipping/dispatches',
    permission: 'shipping.dispatch.view',
    parent: 'shipping/dispatches',
    createCrumbKey: 'shipping.form.title',
    title: {
      moduleKey: 'nav.inventory',
      screenKey: 'shipping.sheet.title',
    },
    ownsFrame: true,
    lazy: () => import('./shipping/dispatch-page'),
  },
];
