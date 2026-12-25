import type { Crumb, MessageKey } from '@loomtiq/ui/shell';
import { routeHref, type WebRoute } from '../modules/registry';

/** The screen's own path, without the record part. */
function pathOf(route: WebRoute): string {
  return `/${routeHref(route)}`;
}

function under(path: string, parent: string): boolean {
  return path !== parent && path.startsWith(`${parent}/`);
}

/** A list and its records can be two routes of one path. The first registered one names the crumb. */
function firstPerPath(routes: readonly WebRoute[]): WebRoute[] {
  const byPath = new Map<string, WebRoute>();
  for (const route of routes) {
    if (!byPath.has(pathOf(route))) {
      byPath.set(pathOf(route), route);
    }
  }
  return [...byPath.values()];
}

function leafOf(route: WebRoute, splat: string | undefined): Crumb | null {
  if (route.crumb) {
    return route.crumb(splat ?? '');
  }
  const leaf = decodeURIComponent(
    (splat ?? '')
      .split('/')
      .filter((part) => part.length > 0)
      .at(-1) ?? '',
  );
  if (leaf.length === 0) {
    return null;
  }
  if (leaf === 'new' && route.createCrumbKey) {
    return { labelKey: route.createCrumbKey };
  }
  return { label: leaf };
}

/** The page heading: the route's create label on a new record ("New company"), else the screen's title. */
export function pageTitleKey(
  route: WebRoute | undefined,
  screenKey: MessageKey,
  splat: string | undefined,
): MessageKey {
  if (!route) {
    return screenKey;
  }
  const leaf = leafOf(route, splat);
  return leaf && 'labelKey' in leaf && leaf.labelKey ? leaf.labelKey : screenKey;
}

/**
 * The breadcrumb for every registered screen, built from the registry so no screen types its own:
 * the module, each screen whose path holds this one (a link when the user may open it), the
 * screen (a link while a record is open), then the record.
 */
export function crumbsFor(
  route: WebRoute | undefined,
  routes: readonly WebRoute[],
  canOpen: (route: WebRoute) => boolean,
  splat: string | undefined,
): Crumb[] {
  if (!route) {
    return [];
  }
  const path = pathOf(route);
  const parents = firstPerPath(
    routes.filter(
      (item) => pathOf(item) !== path && (under(path, pathOf(item)) || item.path === route.parent),
    ),
  )
    .sort((a, b) => pathOf(a).length - pathOf(b).length)
    .map((item): Crumb => ({
      labelKey: item.title.screenKey,
      ...(canOpen(item) ? { href: pathOf(item) } : {}),
    }));
  const leaf = leafOf(route, splat);
  return [
    { labelKey: route.title.moduleKey },
    ...parents,
    { labelKey: route.title.screenKey, ...(leaf ? { href: path } : {}) },
    ...(leaf ? [leaf] : []),
  ];
}
