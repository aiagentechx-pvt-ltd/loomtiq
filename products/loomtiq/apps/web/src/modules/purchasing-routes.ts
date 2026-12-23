import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the route of the new expected receipt is here.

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
