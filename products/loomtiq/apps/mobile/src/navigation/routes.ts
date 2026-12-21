import type { ComponentType } from 'react';
import type { Reachability } from '@loomtiq/mobile-kit';
import { Home } from '../home/home';
import type { SignedInPerson } from '../home/signed-in-person';
import { LookupScreen } from '../lookup/lookup-screen';
import { PutawayScreen } from '../putaway/putaway-screen';
import type { AppSettings } from '../settings';
import type { RouteStack } from './use-route-stack';

/** Every place the app can show. Add a route here when its screen task starts. */
export type AppRoute =
  | { name: 'home' }
  | { name: 'lookup' }
  | { name: 'lookup'; handlingUnitId: string; code: string }
  | { name: 'lookup'; lotId: string }
  | { name: 'lookup'; variantId: string }
  | { name: 'lookup'; locationId: string }
  | { name: 'putaway' }
  | { name: 'receive' };

type RouteName = AppRoute['name'];

export interface ScreenProps extends Pick<RouteStack, 'push' | 'back'> {
  route: AppRoute;
  person: SignedInPerson;
  /** The device's unit and gate, shown in the status strip and under the greeting. */
  device: Pick<AppSettings, 'deviceUnitCode' | 'deviceGateName'>;
  connection: Reachability;
  onSignOut: () => void;
}

/** The built screens. Each later screen task adds one line; a route that is not listed is not built. */
const builtScreens: Partial<Record<RouteName, ComponentType<ScreenProps>>> = {
  home: Home,
  lookup: LookupScreen,
  putaway: PutawayScreen,
};

export function isBuilt(routeName: string): boolean {
  return Object.hasOwn(builtScreens, routeName);
}

/** What a lookup route can name that its screen cannot draw yet (APP-FA06). */
const UNBUILT_LOOKUP_REFERENCES = ['lotId', 'variantId', 'locationId'];

/** Whether the route has a screen to open: a lookup draws a handling unit only. */
export function isRouteBuilt(route: AppRoute): boolean {
  if (!isBuilt(route.name)) return false;
  return !(route.name === 'lookup' && UNBUILT_LOOKUP_REFERENCES.some((key) => key in route));
}

/** The screen that draws a route. A route nobody built draws home, so the person is never stuck. */
export function screenFor(route: AppRoute): ComponentType<ScreenProps> {
  return builtScreens[route.name] ?? Home;
}
