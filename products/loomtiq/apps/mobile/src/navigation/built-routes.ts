import type { AppRoute } from './routes';

/**
 * The routes that have a screen. It is a list of names, not of screens, so a screen can ask
 * whether another route is built without importing `routes.ts`, which imports every screen.
 * `routes.ts` keys its screens by these names, so the compiler keeps the two in step.
 */
const builtRouteNames = [
  'dispense',
  'gatePass',
  'gatePasses',
  'heldStop',
  'home',
  'lookup',
  'packOutput',
  'putaway',
  'receive',
  'receiving',
] as const satisfies readonly AppRoute['name'][];

export type BuiltRouteName = (typeof builtRouteNames)[number];

export function isBuilt(routeName: string): boolean {
  return builtRouteNames.some((builtName) => builtName === routeName);
}
