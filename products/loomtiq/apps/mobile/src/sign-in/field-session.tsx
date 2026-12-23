import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DeviceCredentialStore,
  PushRegistration,
  Reachability,
  SignInSession,
} from '@loomtiq/mobile-kit';
import { useConnection } from '../connection/use-connection';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import {
  useFloorDevice,
  type FloorDeviceState,
  type UseFloorDeviceInput,
} from '../enrolment/use-floor-device';
import { useRouteStack, type RouteStack } from '../navigation/use-route-stack';
import { routeForScreen } from '../push/open-screen';
import type { SignedInPerson } from '../home/signed-in-person';
import type { AppSettings } from '../settings';
import { createFloorSignIn } from './floor-sign-in';
import { PhaseScreen } from './phase-screen';
import { SessionFrame } from './session-frame';
import { currentPerson, phaseAtStart, type Phase } from './session-phase';
import { useSessionExit } from './use-session-exit';
import { sessionLimitsOf } from './use-session-limit';

type TappedScreenRoutes = Pick<RouteStack, 'push' | 'reset'>;

/** A tapped notification starts from home and opens its screen above it; one that names home stays on home. */
function showTappedScreen(screen: string | undefined, routes: TappedScreenRoutes) {
  const tapped = routeForScreen(screen);
  routes.reset();
  if (tapped.name !== 'home') {
    routes.push(tapped);
  }
}

interface FieldSessionProps {
  session: SignInSession;
  settings: AppSettings;
  deviceStore: DeviceCredentialStore;
  /** Makes the push registration; `openScreen` is called with the screen a tapped notification names. */
  openPush: (openScreen: (screen: string | undefined) => void) => PushRegistration;
}

/** The phase, the push registration for it, and the way to change the phase. */
function useSessionPhase(
  {
    session,
    deviceStore,
    openPush,
  }: Pick<FieldSessionProps, 'session' | 'deviceStore' | 'openPush'>,
  { push: openRoute, reset: resetRoutes }: TappedScreenRoutes,
) {
  const [phase, setPhase] = useState<Phase>({ name: 'checking' });
  const phaseName = useRef<Phase['name']>('checking');
  const changePhase = useCallback((next: Phase) => {
    phaseName.current = next.name;
    setPhase(next);
  }, []);
  const push = useMemo(
    () =>
      openPush((screen) => {
        // A tap that arrives while nobody is signed in must not queue a screen for the next person.
        if (phaseName.current === 'signedIn') {
          showTappedScreen(screen, { push: openRoute, reset: resetRoutes });
        }
      }),
    [openPush, openRoute, resetRoutes],
  );

  // Push starts for whoever is signed in, after a sign-in and after a restart with a saved session.
  useEffect(() => {
    if (phase.name === 'signedIn') {
      push.start();
    }
  }, [phase.name, push]);

  useEffect(() => {
    void phaseAtStart({ session, deviceStore, push }).then(changePhase);
  }, [session, deviceStore, push, changePhase]);

  return { phase, changePhase, push };
}

/** This device's enrolment, read each time the launcher shows, and when the network is back after a read that failed. */
function useLauncherDevice(
  onLauncher: boolean,
  connection: Reachability,
  input: UseFloorDeviceInput,
) {
  const floorDevice = useFloorDevice(input);
  const { state, readAgain, dropRead } = floorDevice;
  useEffect(() => {
    if (!onLauncher) {
      return undefined;
    }
    void readAgain();
    // A read that ends later must not take the enrolment from under a PIN step.
    return dropRead;
  }, [onLauncher, readAgain, dropRead]);
  useWhenConnectionReturns(connection, () => {
    if (onLauncher && state.name === 'notRead') {
      void readAgain();
    }
  });
  return floorDevice;
}

interface SignInWaysOptions {
  session: SignInSession;
  deviceStore: DeviceCredentialStore;
  clearSession: () => Promise<void>;
  readDeviceAgain: () => Promise<FloorDeviceState>;
  sessionStarted: () => void;
  resetRoutes: () => void;
  changePhase: (next: Phase) => void;
}

/** The two ways in, both ending at home: the password page in the browser, and a PIN at an enrolled device. */
function signInWays(options: SignInWaysOptions) {
  const { session, sessionStarted, resetRoutes, changePhase } = options;
  const showHome = (person: SignedInPerson) => {
    sessionStarted();
    resetRoutes();
    changePhase({ name: 'signedIn', person });
  };
  const signInWithPassword = () => {
    changePhase({ name: 'signedOut', waiting: true, failed: false });
    session
      .signIn()
      .then(() => currentPerson(session))
      .then(showHome, () => changePhase({ name: 'signedOut', waiting: false, failed: true }));
  };
  return { signInWithPassword, floorSignIn: createFloorSignIn({ ...options, showHome }) };
}

export function FieldSession(props: FieldSessionProps) {
  const { session, settings, deviceStore } = props;
  const { connection, report } = useConnection(settings.apiBaseUrl);
  const { route, push: openRoute, back: backRoute, reset: resetRoutes } = useRouteStack();
  const { phase, changePhase, push } = useSessionPhase(props, {
    push: openRoute,
    reset: resetRoutes,
  });

  const floorDevice = useLauncherDevice(phase.name === 'signedOut', connection, {
    store: deviceStore,
    issuer: settings.iamIssuer,
  });

  const limits = sessionLimitsOf(floorDevice.state, settings);
  const exit = useSessionExit({
    push,
    session,
    report,
    resetRoutes,
    changePhase,
    signedIn: phase.name === 'signedIn',
    enrolled: floorDevice.state.name === 'enrolled',
    limits,
  });

  const { signInWithPassword, floorSignIn } = signInWays({
    session,
    deviceStore,
    clearSession: exit.clearSession,
    readDeviceAgain: floorDevice.readAgain,
    sessionStarted: exit.sessionStarted,
    resetRoutes,
    changePhase,
  });

  return (
    <SessionFrame touch={exit.touch} warning={exit.warning}>
      <PhaseScreen
        phase={phase}
        route={route}
        routes={{ push: openRoute, back: backRoute }}
        session={session}
        settings={settings}
        idleMinutes={limits.idleMinutes}
        connection={connection}
        report={report}
        deviceStore={deviceStore}
        floorDevice={floorDevice}
        floorSignIn={floorSignIn}
        changePhase={changePhase}
        onSignIn={signInWithPassword}
        onSignOut={exit.signOut}
        onSessionRefused={exit.onSessionRefused}
      />
    </SessionFrame>
  );
}
