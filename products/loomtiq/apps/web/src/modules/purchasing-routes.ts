import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the routes added since are here.

export const newExpectedReceiptRoute: WebRoute = {
  path: 'purchasing/inbound/new',
  permission: 'purchasing.expected-receipt.save',
  parent: 'purchasing/inbound',
  title: {
    moduleKey: 'nav.purchasing',
    screenKey: 'purchasing.newExpectedReceipt.title',
  },
  ownsFrame: true,
  lazy: () => import('./purchasing/new-expected-receipt-page'),
};

export const supplierClaimsRoute: WebRoute = {
  path: 'purchasing/supplier-claims',
  permission: 'purchasing.goods-receipt.view',
  alsoNeeds: ['purchasing.goods-receipt.view'],
  nav: { group: 'purchasing', link: 'supplier-claims' },
  title: {
    moduleKey: 'nav.purchasing',
    screenKey: 'nav.purchasing.claims',
  },
  lazy: () => import('./purchasing/supplier-claims-page'),
};
