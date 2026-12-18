import type { WebRoute } from './registry';
import { supplierRoutes } from './supplier-routes';

// registry.ts is at its max-lines limit; the floor sign-in screens, the helpdesk and the supplier
// portal's routes are the routes that follow its own list.
const floorRoutes: readonly WebRoute[] = [
  {
    path: 'administration/devices',
    permission: 'access.devices.view',
    corporateOnly: true,
    nav: { group: 'administration', link: 'devices' },
    title: { moduleKey: 'nav.administration', screenKey: 'access.devices.title' },
    ownsFrame: true,
    lazy: () => import('./access/device-page'),
  },
];

// The helpdesk follows Administration so the menu keeps Administration before Helpdesk.
const helpdeskRoutes: readonly WebRoute[] = [
  {
    // The person's own tickets and one ticket (`/helpdesk/tickets/<id>`). Reached from the footer
    // Helpdesk menu, not the rail. Not under `/support`, which the dev server sends to the API.
    path: 'helpdesk/tickets/*',
    href: 'helpdesk/tickets',
    permission: 'support.tickets.view',
    nav: { group: 'support', link: 'my-tickets' },
    title: {
      moduleKey: 'support.helpdesk',
      screenKey: 'support.view.mine',
    },
    ownsFrame: true,
    lazy: () => import('./access/my-tickets-page'),
  },
];

export const trailingRoutes: readonly WebRoute[] = [
  ...floorRoutes,
  ...helpdeskRoutes,
  ...supplierRoutes,
];
