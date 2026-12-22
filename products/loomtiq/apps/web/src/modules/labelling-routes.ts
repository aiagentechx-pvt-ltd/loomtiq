import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the printing routes are listed here. The print log is a
// read of the same menu as the printers, so both open on labelling.printer.view.
export const labellingRoutes: readonly WebRoute[] = [
  {
    path: 'labelling/printers',
    permission: 'labelling.printer.view',
    nav: { group: 'administration', link: 'printers' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'labelling.printers.title',
    },
    ownsFrame: true,
    lazy: () => import('./labelling/printer-page'),
  },
  {
    path: 'labelling/jobs',
    permission: 'labelling.printer.view',
    nav: { group: 'administration', link: 'print-log' },
    title: {
      moduleKey: 'nav.administration',
      screenKey: 'labelling.jobs.title',
    },
    ownsFrame: true,
    lazy: () => import('./labelling/job-history-page'),
  },
];
