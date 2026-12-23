import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import type {
  DeviceCredentialStore,
  PushRegistration,
  Reachability,
  SignInSession,
} from '@loomtiq/mobile-kit';
import { FloorFrame } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import {
  connectionStatusKey,
  useConnection,
  type ConnectionReport,
} from '../connection/use-connection';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { EnrolDevice } from '../enrolment/enrol-device';
import { useFloorDevice, type UseFloorDeviceInput } from '../enrolment/use-floor-device';
import { screenFor, type AppRoute } from '../navigation/routes';
import { useRouteStack, type RouteStack } from '../navigation/use-route-stack';
import { routeForScreen } from '../push/open-screen';
import { signedInPersonFrom, type SignedInPerson } from '../home/signed-in-person';
import type { AppSettings } from '../settings';
import { EnrolmentNotice } from './enrolment-notice';
import { idleDeadline, isIdleDue, millisecondsUntilDue } from './idle-timer';
import { Launcher } from './launcher';

type SignedOutPhase = {
  name: 'signedOut';
  waiting: boolean;
  failed: boolean;
  idleMinutes?: number;
};

type Phase =
  | { name: 'checking' }
  | SignedOutPhase
  | { name: 'enrolling' }
  | { name: 'signedIn'; person: SignedInPerson };

const signedOutIdle: SignedOutPhase = { name: 'signedOut', waiting: false, failed: false };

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

/** Who holds the device now: the launcher when nobody is signed in, the home when someone is. */
async function currentPerson(session: SignInSession): Promise<SignedInPerson> {
  const person = signedInPersonFrom(await session.accessToken());
  if (person === null) {
    throw new Error('The access token does not say who is signed in.');
  }
  return person;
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

/** The empty frame shown while the saved session is checked. */
function CheckingFrame({ connection }: { connection: Reachability }) {
  return (
    <FloorFrame titleKey="shell.header.brand" statusKey={connectionStatusKey(connection)}>
      {null}
    </FloorFrame>
  );
}

interface PhaseScreenProps {
  phase: Phase;
  route: AppRoute;
  routes: Pick<RouteStack, 'push' | 'back'>;
  settings: AppSettings;
  connection: Reachability;
  deviceStore: DeviceCredentialStore;
  floorDevice: ReturnType<typeof useFloorDevice>;
  onSignIn: () => void;
  onEnrol: () => void;
  onEnrolClosed: () => void;
  onSignOut: () => void;
}

/** The screen for the phase: the checking frame, the route's screen, the enrolment, or the launcher. */
function PhaseScreen({
  phase,
  route,
  routes,
  settings,
  connection,
  deviceStore,
  floorDevice,
  onSignIn,
  onEnrol,
  onEnrolClosed,
  onSignOut,
}: PhaseScreenProps) {
  if (phase.name === 'checking') {
    return <CheckingFrame connection={connection} />;
  }
  if (phase.name === 'signedIn') {
    const Screen = screenFor(route);
    return (
      <Screen
        route={route}
        {...routes}
        person={phase.person}
        device={settings}
        connection={connection}
        onSignOut={onSignOut}
      />
    );
  }
  if (phase.name === 'enrolling') {
    return (
      <EnrolDevice
        store={deviceStore}
        issuer={settings.iamIssuer}
        unitCode={settings.deviceUnitCode}
        connection={connection}
        onEnrolled={floorDevice.keepEnrolment}
        onClose={onEnrolClosed}
      />
    );
  }
  return (
    <Launcher
      device={settings}
      connection={connection}
      enrolmentNotice={
        <EnrolmentNotice
          enrolment={floorDevice.state}
          waiting={phase.waiting}
          onEnrol={onEnrol}
          onReadAgain={floorDevice.readAgain}
        />
      }
      onSignIn={onSignIn}
      waiting={phase.waiting}
      failed={phase.failed}
      idleSignedOutMinutes={phase.idleMinutes}
    />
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
 * opens the way for the next one. `touch` restarts the idle deadline.
 */
function useSessionExit(options: SessionExitOptions) {
  const { push, session, report, resetRoutes, changePhase, signedIn, idleMinutes } = options;
  const ending = useRef(false);
  const sessionStarted = () => {
    ending.current = false;
  };
  /** After a failed step the person stays signed in and can try again. */
  const endSession = async (signedOutPhase: Phase): Promise<SignOutResult> => {
    if (ending.current) {
      return 'busy';
    }
    ending.current = true;
    try {
      // The device token is removed while the access token still works: the session clears after it.
      await push.stop();
      await session.signOut();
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
  return { signOut, touch, sessionStarted };
}

/** This device's enrolment, read each time the launcher shows, and when the network is back after a read that failed. */
function useLauncherDevice(
  onLauncher: boolean,
  connection: Reachability,
  input: UseFloorDeviceInput,
) {
  const floorDevice = useFloorDevice(input);
  const { state, readAgain } = floorDevice;
  useEffect(() => {
    if (onLauncher) {
      void readAgain();
    }
  }, [onLauncher, readAgain]);
  useWhenConnectionReturns(connection, () => {
    if (onLauncher && state.name === 'notRead') {
      void readAgain();
    }
  });
  return floorDevice;
}

interface PasswordSignInOptions {
  session: SignInSession;
  changePhase: (next: Phase) => void;
  sessionStarted: () => void;
  resetRoutes: () => void;
}

/** The password route: the identity provider's page in the browser, then the home. */
function usePasswordSignIn(options: PasswordSignInOptions) {
  const { session, changePhase, sessionStarted, resetRoutes } = options;
  return () => {
    changePhase({ name: 'signedOut', waiting: true, failed: false });
    session
      .signIn()
      .then(() => currentPerson(session))
      .then(
        (person) => {
          sessionStarted();
          resetRoutes();
          changePhase({ name: 'signedIn', person });
        },
        () => changePhase({ name: 'signedOut', waiting: false, failed: true }),
      );
  };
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

  const { signOut, touch, sessionStarted } = useSessionExit({
    push,
    session,
    report,
    resetRoutes,
    changePhase,
    signedIn: phase.name === 'signedIn',
    idleMinutes: settings.deviceIdleMinutes,
  });

  const signIn = usePasswordSignIn({ session, changePhase, sessionStarted, resetRoutes });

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
        onSignIn={signIn}
        onEnrol={() => changePhase({ name: 'enrolling' })}
        onEnrolClosed={() => changePhase(signedOutIdle)}
        onSignOut={signOut}
      />
    </View>
  );
}
