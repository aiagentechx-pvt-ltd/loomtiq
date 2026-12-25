import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the overview routes are listed here.
export const overviewRoutes: readonly WebRoute[] = [
  {
    path: 'overview/executive',
    permission: 'purchasing.expected-receipt.view',
    anyOf: [
      'purchasing.expected-receipt.view',
      'quality.request.view',
      'inventory.stock.view',
      'inventory.stock-count.view',
      'integration.delivery.view',
    ],
    // The kit draws the chart glyph for this group key; the label is Overview.
    nav: { group: 'reporting', link: 'executive' },
    title: {
      moduleKey: 'nav.overview',
      screenKey: 'nav.overview.executive',
    },
    ownsFrame: true,
    lazy: () => import('./overview/executive-page'),
  },
];
