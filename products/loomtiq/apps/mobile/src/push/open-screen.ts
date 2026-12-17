/** The screens a notification can open. Add a screen here and in `screenByRoute` in field-session.tsx. */
export type AppRoute = 'home';

const routeByScreen = new Map<string, AppRoute>([['home', 'home']]);

/** The route for `data.screen` of a tapped notification. A screen the app does not have opens home. */
export function routeForScreen(screen: string | undefined): AppRoute {
  if (screen === undefined) {
    return 'home';
  }
  return routeByScreen.get(screen) ?? 'home';
}
