import { translate, type RecentRow } from '@loomtiq/ui/shell';
import { assignmentAllows, routeAllowed, routeHref, type WebRoute } from '../modules/registry';
import type { MenuResponse } from '../session/menu';
import type { RecentItem } from '../session/recent';

/**
 * What opening this route records. A path below the screen (`branches/CMB`) is a record, named by
 * its last part. A new, unsaved record is not recorded. No route says yet that its records belong
 * to a branch, so every item is kept with no branch and shows in each of the user's branches.
 */
export function recentFor(
  route: WebRoute,
  splat: string | undefined,
  pathname: string,
): Omit<RecentItem, 'at'> | null {
  // Recent items are found again by their menu link; a route with none is not recorded.
  const nav = route.nav;
  if (!nav) {
    return null;
  }
  if (route.crumb) {
    const crumb = route.crumb(splat ?? '');
    if (!crumb) {
      return { path: `/${routeHref(route)}`, link: nav.link, label: null, branchId: null };
    }
    // A crumb by key names a new, unsaved record.
    return 'label' in crumb
      ? { path: pathname, link: nav.link, label: crumb.label ?? null, branchId: null }
      : null;
  }
  // The router has already decoded the splat.
  const leaf =
    (splat ?? '')
      .split('/')
      .filter((part) => part.length > 0)
      .at(-1) ?? '';
  if (leaf.length === 0) {
    return { path: `/${routeHref(route)}`, link: nav.link, label: null, branchId: null };
  }
  if (leaf === 'new') {
    return null;
  }
  return { path: pathname, link: nav.link, label: leaf, branchId: null };
}

/**
 * The rows My Home draws: only screens the user still holds, and records of no branch or of the
 * tab's branch. Items stay stored, so one comes back with its grant or its branch.
 */
export function recentRows(
  items: readonly RecentItem[],
  menu: MenuResponse,
  routes: readonly WebRoute[],
): RecentRow[] {
  const rows: RecentRow[] = [];
  for (const item of items) {
    const route = routes.find((candidate) => candidate.nav?.link === item.link);
    if (
      !route ||
      !routeAllowed(menu, route) ||
      !assignmentAllows(route, menu.assignment?.level) ||
      (item.branchId !== null && item.branchId !== menu.activeBranchId)
    ) {
      continue;
    }
    const screen = translate(route.title.screenKey);
    rows.push({
      key: item.path,
      kind: item.label === null ? 'screen' : 'record',
      label: item.label ?? screen,
      ...(item.label === null ? {} : { detail: screen }),
      at: item.at,
      href: item.path,
    });
  }
  return rows;
}
