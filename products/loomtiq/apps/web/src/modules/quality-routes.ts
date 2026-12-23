import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the decision and inspection capture routes are listed here.
export const inspectionRoutes: readonly WebRoute[] = [
  {
    path: 'quality/requests/*',
    href: 'quality/requests',
    permission: 'quality.disposition.save',
    parent: 'quality/worklist',
    title: {
      moduleKey: 'nav.quality',
      screenKey: 'nav.quality.disposition',
    },
    ownsFrame: true,
    lazy: () => import('./quality/disposition-page'),
  },
  {
    path: 'quality/inspections/*',
    href: 'quality/inspections',
    permission: 'quality.inspection.save',
    parent: 'quality/worklist',
    title: {
      moduleKey: 'nav.quality',
      screenKey: 'nav.quality.capture',
    },
    ownsFrame: true,
    lazy: () => import('./quality/inspection-page'),
  },
];
