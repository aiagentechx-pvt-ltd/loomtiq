import { isBuilt } from '../navigation/built-routes';
import type { AppRoute } from '../navigation/routes';

/** The route each server screen name asks for. A route that is not built yet opens home instead. */
const routeByScreen = new Map<string, AppRoute>([
  ['home', { name: 'home' }],
  ['gate.arrivals', { name: 'receive' }],
]);

/**
 * The route for `data.screen` of a tapped notification. A screen the app does not have, or has
 * not built yet, opens home. Every tap gets its own route object, so a screen that is already
 * open sees a new tap as a new route and reads again.
 */
export function routeForScreen(screen: string | undefined): AppRoute {
  const route = screen === undefined ? undefined : routeByScreen.get(screen);
  return route !== undefined && isBuilt(route.name) ? { ...route } : { name: 'home' };
}
