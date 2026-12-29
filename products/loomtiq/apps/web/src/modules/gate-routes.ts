import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the gate's own routes are listed here. The doors are
// master data of the branch, so they stand under Administration and not beside the gate page.
export const gateRoutes: readonly WebRoute[] = [
  {
    path: 'administration/gate-doors',
    permission: 'gate.dock-door.view',
    nav: { group: 'administration', link: 'gate-doors' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'gate.dockDoor.title',
    },
    ownsFrame: true,
    lazy: () => import('./gate/dock-doors-page'),
  },
];
