import { isBuilt, type AppRoute } from '../navigation/routes';

/** The route each server screen name asks for. A route that is not built yet opens home instead. */
const routeByScreen = new Map<string, AppRoute>([
  ['home', { name: 'home' }],
  ['gate.arrivals', { name: 'receive' }],
]);

/**
 * The route for `data.screen` of a tapped notification. A screen the app does not have, or has
 * not built yet, opens home. `built` is a parameter so a test can stand in for a later screen task.
 */
export function routeForScreen(
  screen: string | undefined,
  built: (routeName: string) => boolean = isBuilt,
): AppRoute {
  const route = screen === undefined ? undefined : routeByScreen.get(screen);
  return route !== undefined && built(route.name) ? route : { name: 'home' };
}
