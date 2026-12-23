import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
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
import { idleDeadline, isIdleDue, millisecondsUntilDue } from './idle-timer';
import { PhaseScreen } from './phase-screen';
import { currentPerson, signedOutIdle, type Phase } from './session-phase';

type TappedScreenRoutes = Pick<RouteStack, 'push' | 'reset'>;

/** A tapped notification starts from home and opens its screen above it; one that names home stays on home. */
function showTappedScreen(screen: string | undefined, routes: TappedScreenRoutes) {
  const tapped = routeForScreen(screen);
  routes.reset();
  if (tapped.name !== 'home') {
    routes.push(tapped);
  }
}

/** `busy` means another sign-out is already running, so this call did nothing. */
type SignOutResult = 'signedOut' | 'failed' | 'busy';

const styles = StyleSheet.create({ touchCapture: { flex: 1 } });

/**
 * Signs the person out once nothing has touched the screen for `idleMinutes`, also when the app
 * comes back from the background past the deadline. It runs only while `active`. Returns the touch
 * handler that restarts the deadline. A client timer for a shared device, not a security control.
 * `onIdle` answers how the sign-out went; after a failed one the deadline restarts and the timer
 * waits again.
 */
function useIdleSignOut(
  active: boolean,
  idleMinutes: number,
  onIdle: () => Promise<SignOutResult>,
) {
  const deadline = useRef(0);
  const latestOnIdle = useRef(onIdle);
  latestOnIdle.current = onIdle;

  const touch = useCallback(() => {
    deadline.current = idleDeadline(Date.now(), idleMinutes);
  }, [idleMinutes]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    touch();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const arm = () => {
      timer = setTimeout(checkDeadline, millisecondsUntilDue(deadline.current, Date.now()));
    };
    // A touch only moves the deadline, so the timer checks it and waits again when it is not reached.
    function checkDeadline() {
      if (isIdleDue(deadline.current, Date.now())) {
        signOutIdlePerson();
        return;
      }
      arm();
    }
    function signOutIdlePerson() {
      clearTimeout(timer);
      latestOnIdle.current().then((result) => {
        if (result === 'failed' && !stopped) {
          touch();
          arm();
        }
      });
    }
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active' && isIdleDue(deadline.current, Date.now())) {
        signOutIdlePerson();
      }
    });
    arm();
    return () => {
      stopped = true;
      clearTimeout(timer);
      appState.remove();
    };
  }, [active, touch]);

  return touch;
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

interface SessionExitOptions {
  push: PushRegistration;
  session: SignInSession;
  report: ConnectionReport;
  resetRoutes: () => void;
  changePhase: (next: Phase) => void;
  signedIn: boolean;
  idleMinutes: number;
}

/**
 * The way out of a session: the Sign out button and the idle timeout. One sign-out runs at a time,
 * because an overdue timer, a return from the background and the button can meet. `sessionStarted`
 * opens the way for the next one. `touch` restarts the idle deadline. `clearSession` ends whatever
 * session is stored, with no change of screen.
 */
function useSessionExit(options: SessionExitOptions) {
  const { push, session, report, resetRoutes, changePhase, signedIn, idleMinutes } = options;
  const ending = useRef(false);
  const sessionStarted = () => {
    ending.current = false;
  };
  const clearSession = async () => {
    // The device token is removed while the access token still works: the session clears after it.
    await push.stop();
    await session.signOut();
  };
  /** After a failed step the person stays signed in and can try again. */
  const endSession = async (signedOutPhase: Phase): Promise<SignOutResult> => {
    if (ending.current) {
      return 'busy';
    }
    ending.current = true;
    try {
      await clearSession();
    } catch (error) {
      ending.current = false;
      report.callFailed(error);
      return 'failed';
    }
    resetRoutes();
    changePhase(signedOutPhase);
    return 'signedOut';
  };
  const signOut = () => {
    endSession(signedOutIdle);
  };
  const onIdleTimeout = () => endSession({ ...signedOutIdle, idleMinutes });
  const touch = useIdleSignOut(signedIn, idleMinutes, onIdleTimeout);
  return { signOut, touch, sessionStarted, clearSession };
}

/** This device's enrolment, read each time the launcher shows, and when the network is back after a read that failed. */
function useLauncherDevice(phase: Phase, connection: Reachability, input: UseFloorDeviceInput) {
  // Not while the password page is open: an enrolment found then would open a PIN step under that sign-in.
  const onLauncher = phase.name === 'signedOut' && !phase.waiting;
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

  const floorDevice = useLauncherDevice(phase, connection, {
    store: deviceStore,
    issuer: settings.iamIssuer,
  });

  const { signOut, touch, sessionStarted, clearSession } = useSessionExit({
    push,
    session,
    report,
    resetRoutes,
    changePhase,
    signedIn: phase.name === 'signedIn',
    idleMinutes: settings.deviceIdleMinutes,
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
    <View
      style={styles.touchCapture}
      testID="idle-touch-capture"
      onStartShouldSetResponderCapture={() => {
        touch();
        return false;
      }}
    >
      <PhaseScreen
        phase={phase}
        route={route}
        routes={{ push: openRoute, back: backRoute }}
        settings={settings}
        connection={connection}
        deviceStore={deviceStore}
        floorDevice={floorDevice}
        floorSignIn={floorSignIn}
        changePhase={changePhase}
        onSignIn={signInWithPassword}
        onSignOut={signOut}
      />
    </View>
  );
}
