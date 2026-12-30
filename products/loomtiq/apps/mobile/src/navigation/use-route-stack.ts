import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import type { AppRoute } from './routes';

const homeRoute: AppRoute = { name: 'home' };

export type RouteStack = ReturnType<typeof useRouteStack>;

/** The routes the person has opened, newest last. Android Back removes the newest one. */
export function useRouteStack() {
  const [stack, setStack] = useState<AppRoute[]>([homeRoute]);

  const push = useCallback((route: AppRoute) => setStack((opened) => [...opened, route]), []);
  const back = useCallback(
    () => setStack((opened) => (opened.length > 1 ? opened.slice(0, -1) : opened)),
    [],
  );
  /** Leaves the newest route for `route`: back to it where it is open already, else in the newest one's place. */
  const backTo = useCallback(
    (route: AppRoute) =>
      setStack((opened) => {
        const openAt = opened.findIndex(({ name }) => name === route.name);
        return [...opened.slice(0, openAt === -1 ? -1 : openAt), route];
      }),
    [],
  );
  const reset = useCallback(() => setStack([homeRoute]), []);

  // Back is taken over only above home: on home the Android default runs and the app can close.
  const canGoBack = stack.length > 1;
  const stackLength = useRef(stack.length);
  stackLength.current = stack.length;
  useEffect(() => {
    if (!canGoBack) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // A press that arrives before the listener is removed must still reach Android on home.
      if (stackLength.current <= 1) {
        return false;
      }
      back();
      return true;
    });
    return () => subscription.remove();
  }, [canGoBack, back]);

  return { route: stack.at(-1) ?? homeRoute, push, back, backTo, reset };
}
