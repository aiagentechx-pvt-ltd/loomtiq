import type { NavGroup } from '@loomtiq/ui/shell';
import { assignmentAllows, routeAllowed, type WebRoute } from '../modules/registry';
import { partyRouteAllowed } from '../modules/supplier-routes';
import type { MenuResponse } from '../session/menu';

/**
 * Builds the shell menu from the product's route registry: one link per registered screen the
 * person may open, grouped as the routes name them. Packaging (and any other unregistered) screens
 * never appear.
 */
export function navigationFor(menu: MenuResponse, routes: readonly WebRoute[]): NavGroup[] {
  const allowed = routes
    .filter((route) => routeAllowed(menu, route) && partyRouteAllowed(menu, route))
    .filter((route) => assignmentAllows(route, menu.assignment?.level));

  const groups: NavGroup[] = [];
  const byKey = new Map<string, NavGroup>();

  for (const route of allowed) {
    // A registered screen with no menu link (for example a framed detail under another screen) stays out of nav.
    const nav = route.nav;
    if (!nav) {
      continue;
    }
    let group = byKey.get(nav.group);
    if (!group) {
      group = {
        key: nav.group,
        iconKey: nav.group,
        labelKey: route.title.moduleKey,
        links: [],
      };
      byKey.set(nav.group, group);
      groups.push(group);
    }
    if (group.links.some((link) => link.key === nav.link)) {
      continue;
    }
    group.links.push({
      key: nav.link,
      labelKey: route.title.screenKey,
    });
  }

  return groups;
}
