import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the gate's own routes are listed here.

/** The register sits in the Warehouse group, next to Gate entry. */
export const gatePassRoutes: readonly WebRoute[] = [
  {
    path: 'purchasing/gate-passes',
    permission: 'gate.visit.view',
    alsoNeeds: ['gate.visit.view'],
    nav: { group: 'purchasing', link: 'gate-passes' },
    title: {
      moduleKey: 'nav.purchasing',
      screenKey: 'gate.register.title',
    },
    ownsFrame: true,
    lazy: () => import('./gate/pass-register-page'),
  },
];

// The doors are master data of the branch, so they stand under Administration and not beside the gate page.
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
