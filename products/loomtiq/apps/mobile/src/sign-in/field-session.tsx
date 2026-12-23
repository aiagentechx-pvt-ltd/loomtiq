import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DeviceCredentialStore,
  PushRegistration,
  Reachability,
  SignInSession,
} from '@loomtiq/mobile-kit';
import { FieldApiProvider } from '../api/field-api-context';
import { useConnection, type ConnectionReport } from '../connection/use-connection';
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
import { currentPerson, signedOutIdle, type Phase } from './session-phase';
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

export function FieldSession(props: FieldSessionProps) {
  const { connection, report } = useConnection(props.settings.apiBaseUrl);
  return (
    <FieldApiProvider session={props.session} settings={props.settings} report={report}>
      <SessionScreens {...props} connection={connection} report={report} />
    </FieldApiProvider>
  );
}

/** The phase, the push registration for it, and the way to change the phase. */
function useSessionPhase(
  session: SignInSession,
  openPush: FieldSessionProps['openPush'],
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

  // A saved session survives a restart; a refused refresh or an empty vault lands on the launcher.
  useEffect(() => {
    currentPerson(session).then(
      (person) => changePhase({ name: 'signedIn', person }),
      () => changePhase(signedOutIdle),
    );
  }, [session, changePhase]);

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

function SessionScreens({
  session,
  settings,
  deviceStore,
  openPush,
  connection,
  report,
}: FieldSessionProps & { connection: Reachability; report: ConnectionReport }) {
  const { route, push: openRoute, back: backRoute, reset: resetRoutes } = useRouteStack();
  const { phase, changePhase, push } = useSessionPhase(session, openPush, {
    push: openRoute,
    reset: resetRoutes,
  });

  const floorDevice = useLauncherDevice(phase.name === 'signedOut', connection, {
    store: deviceStore,
    issuer: settings.iamIssuer,
  });

  const limits = sessionLimitsOf(floorDevice.state, settings);
  const { signOut, touch, warning, sessionStarted, clearSession } = useSessionExit({
    push,
    session,
    report,
    resetRoutes,
    changePhase,
    signedIn: phase.name === 'signedIn',
    limits,
  });

  const { signInWithPassword, floorSignIn } = signInWays({
    session,
    deviceStore,
    clearSession,
    readDeviceAgain: floorDevice.readAgain,
    sessionStarted,
    resetRoutes,
    changePhase,
  });

  return (
    <SessionFrame touch={touch} warning={warning}>
      <PhaseScreen
        phase={phase}
        route={route}
        routes={{ push: openRoute, back: backRoute }}
        settings={settings}
        idleMinutes={limits.idleMinutes}
        connection={connection}
        deviceStore={deviceStore}
        floorDevice={floorDevice}
        floorSignIn={floorSignIn}
        changePhase={changePhase}
        onSignIn={signInWithPassword}
        onSignOut={signOut}
      />
    </SessionFrame>
  );
}
