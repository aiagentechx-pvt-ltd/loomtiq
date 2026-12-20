import { useEffect, useMemo, useState } from 'react';
import type { PushRegistration, Reachability, SignInSession } from '@loomtiq/mobile-kit';
import { FloorFrame } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import { connectionStatusKey, useConnection } from '../connection/use-connection';
import { screenFor } from '../navigation/routes';
import { useRouteStack, type RouteStack } from '../navigation/use-route-stack';
import { routeForScreen } from '../push/open-screen';
import { signedInPersonFrom, type SignedInPerson } from '../home/signed-in-person';
import type { AppSettings } from '../settings';
import { Launcher } from './launcher';

type Phase =
  | { name: 'checking' }
  | { name: 'signedOut'; waiting: boolean; failed: boolean }
  | { name: 'signedIn'; person: SignedInPerson };

const signedOutIdle: Phase = { name: 'signedOut', waiting: false, failed: false };

type TappedScreenRoutes = Pick<RouteStack, 'push' | 'reset'>;

/** A tapped notification opens its screen above home; one that names home goes back to it. */
function showTappedScreen(screen: string | undefined, routes: TappedScreenRoutes) {
  const tapped = routeForScreen(screen);
  if (tapped.name === 'home') {
    routes.reset();
    return;
  }
  routes.push(tapped);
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
  /** Makes the push registration; `openScreen` is called with the screen a tapped notification names. */
  openPush: (openScreen: (screen: string | undefined) => void) => PushRegistration;
}

export function FieldSession(props: FieldSessionProps) {
  const { connection, report } = useConnection(props.settings.apiBaseUrl);
  return (
    <FieldApiProvider session={props.session} settings={props.settings} report={report}>
      <SessionScreens {...props} connection={connection} />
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

function SessionScreens({
  session,
  settings,
  openPush,
  connection,
}: FieldSessionProps & { connection: Reachability }) {
  const [phase, setPhase] = useState<Phase>({ name: 'checking' });
  const { route, push: openRoute, reset: resetRoutes } = useRouteStack();
  const push = useMemo(
    () => openPush((screen) => showTappedScreen(screen, { push: openRoute, reset: resetRoutes })),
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
      (person) => setPhase({ name: 'signedIn', person }),
      () => setPhase(signedOutIdle),
    );
  }, [session]);

  const signIn = () => {
    setPhase({ name: 'signedOut', waiting: true, failed: false });
    session
      .signIn()
      .then(() => currentPerson(session))
      .then(
        (person) => setPhase({ name: 'signedIn', person }),
        () => setPhase({ name: 'signedOut', waiting: false, failed: true }),
      );
  };

  const signOut = () => {
    // The device token is removed while the access token still works: the session clears after it.
    push
      .stop()
      .then(() => session.signOut())
      .then(() => {
        resetRoutes();
        setPhase(signedOutIdle);
      });
  };

  if (phase.name === 'checking') {
    return <CheckingFrame connection={connection} />;
  }
  if (phase.name === 'signedIn') {
    const Screen = screenFor(route);
    return <Screen person={phase.person} connection={connection} onSignOut={signOut} />;
  }
  return (
    <Launcher
      device={settings}
      connection={connection}
      onSignIn={signIn}
      waiting={phase.waiting}
      failed={phase.failed}
    />
  );
}
