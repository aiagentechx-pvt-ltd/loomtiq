import { useCallback, useEffect, useState } from 'react';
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
  const reset = useCallback(() => setStack([homeRoute]), []);

  // Back is taken over only above home: on home the Android default runs and the app can close.
  const canGoBack = stack.length > 1;
  useEffect(() => {
    if (!canGoBack) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [canGoBack, back]);

  return { route: stack.at(-1) ?? homeRoute, push, back, reset };
}
