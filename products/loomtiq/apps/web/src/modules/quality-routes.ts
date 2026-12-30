import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the quality routes other than the worklist are listed here.
export const qualityRoutes: readonly WebRoute[] = [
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
  {
    path: 'quality/standards',
    permission: 'quality.inspection.view',
    alsoNeeds: ['quality.inspection.view'],
    nav: { group: 'quality', link: 'standards' },
    title: {
      moduleKey: 'nav.quality',
      screenKey: 'quality.standards.title',
    },
    ownsFrame: true,
    lazy: () => import('./quality/standards-page'),
  },
  {
    path: 'quality/suppliers',
    permission: 'quality.request.view',
    nav: { group: 'quality', link: 'suppliers' },
    title: {
      moduleKey: 'nav.quality',
      screenKey: 'nav.quality.suppliers',
    },
    ownsFrame: true,
    lazy: () => import('./quality/supplier-quality-page'),
  },
  {
    path: 'quality/point-limits',
    permission: 'quality.standard-limit.view',
    nav: { group: 'quality', link: 'point-limits' },
    title: {
      moduleKey: 'nav.quality',
      screenKey: 'nav.quality.pointLimits',
    },
    corporateOnly: true,
    ownsFrame: true,
    lazy: () => import('./quality/point-limits-page'),
  },
];
