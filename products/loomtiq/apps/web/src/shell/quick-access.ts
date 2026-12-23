import type { preferenceLimits } from '@loomtiq/contracts';
import type { QuickAccessItem } from '@loomtiq/ui/shell';
import { assignmentAllows, routeAllowed, type WebRoute } from '../modules/registry';
import type { MenuResponse } from '../session/menu';

/** The contract's limit, typed against it so the two cannot drift; the import stays type-only to keep zod out of the shell chunk. */
export const quickAccessLimit: typeof preferenceLimits.quickAccess = 12;

/** A route's screen key (`module.screen`): its permission without the action, as preferences store it. */
export function screenKeyOf(route: WebRoute): string {
  return route.permission.split('.').slice(0, 2).join('.');
}

/** Whether a route is the screen its key names. A landing page borrows the key of a screen it gathers, so it is not. */
function ownsScreenKey(route: WebRoute): boolean {
  return route.anyOf === undefined;
}

/** The screens the user may open, in registry order, as Quick access offers them. */
export function quickAccessAvailable(
  menu: MenuResponse,
  routes: readonly WebRoute[],
): QuickAccessItem[] {
  const items: QuickAccessItem[] = [];
  const seen = new Set<string>();
  for (const route of routes.filter(ownsScreenKey)) {
    if (!routeAllowed(menu, route) || !assignmentAllows(route, menu.assignment?.level)) {
      continue;
    }
    const key = screenKeyOf(route);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      key,
      labelKey: route.title.screenKey,
      ...(route.nav?.group ? { iconKey: route.nav.group } : {}),
    });
  }
  return items;
}

/** The saved shortcuts in their order, leaving out any the user can no longer open. The saved list is not rewritten. */
export function quickAccessPlaced(
  saved: readonly string[] | null | undefined,
  available: readonly QuickAccessItem[],
): QuickAccessItem[] {
  const byKey = new Map(available.map((item) => [item.key, item]));
  const placed: QuickAccessItem[] = [];
  for (const key of new Set(saved ?? [])) {
    const item = byKey.get(key);
    if (item) placed.push(item);
  }
  return placed;
}

/** The route a screen key opens. */
export function routeForScreen(key: string, routes: readonly WebRoute[]): WebRoute | undefined {
  return routes.find((route) => ownsScreenKey(route) && screenKeyOf(route) === key);
}
