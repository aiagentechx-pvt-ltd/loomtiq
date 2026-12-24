import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the connector routes are listed here.

const HUB_PATH = 'connectors/hub';
const DELIVERY_VIEW = 'integration.delivery.view';
const CONNECTION_VIEW = 'integration.connection.view';
const nav = (link: string) => ({ group: 'connectors', link });

/** The names and counts of the connections are read with `integration.delivery.view` alone. */
export const integrationRoutes: readonly WebRoute[] = [
  {
    path: HUB_PATH,
    permission: DELIVERY_VIEW,
    alsoNeeds: [DELIVERY_VIEW],
    nav: nav('hub'),
    title: { moduleKey: 'integration.crumb', screenKey: 'integration.hub.crumb' },
    ownsFrame: true,
    lazy: () => import('./integration/hub-page'),
  },
  {
    path: 'connectors/setup/*',
    href: 'connectors/setup',
    permission: CONNECTION_VIEW,
    // Without a connection in its address the page goes to the hub.
    alsoNeeds: [CONNECTION_VIEW, DELIVERY_VIEW],
    parent: HUB_PATH,
    title: { moduleKey: 'integration.crumb', screenKey: 'integration.setup.crumb' },
    ownsFrame: true,
    lazy: () => import('./integration/setup-page'),
  },
  {
    path: 'connectors/mapping/*',
    href: 'connectors/mapping',
    permission: 'integration.mapping.view',
    alsoNeeds: ['integration.mapping.view', CONNECTION_VIEW, DELIVERY_VIEW],
    parent: HUB_PATH,
    title: { moduleKey: 'integration.crumb', screenKey: 'integration.mapping.crumb' },
    ownsFrame: true,
    lazy: () => import('./integration/mapping-page'),
  },
  {
    path: 'connectors/runs',
    permission: DELIVERY_VIEW,
    alsoNeeds: [DELIVERY_VIEW],
    nav: nav('runs'),
    title: { moduleKey: 'integration.crumb', screenKey: 'integration.runs.crumb' },
    ownsFrame: true,
    lazy: () => import('./integration/runs-page'),
  },
  {
    path: 'connectors/reconciliation',
    permission: 'integration.reconciliation.view',
    alsoNeeds: ['integration.reconciliation.view', DELIVERY_VIEW],
    nav: nav('reconciliation'),
    title: { moduleKey: 'integration.crumb', screenKey: 'integration.reconcile.crumb' },
    ownsFrame: true,
    lazy: () => import('./integration/reconcile-page'),
  },
];
