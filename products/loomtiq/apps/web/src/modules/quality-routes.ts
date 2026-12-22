import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the inspection capture route is listed here.
export const inspectionRoutes: readonly WebRoute[] = [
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
