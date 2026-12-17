import { useEffect, useState } from 'react';
import type { SignInSession } from '@loomtiq/mobile-kit';
import { FloorFrame } from '@loomtiq/mobile-ui';
import { Home } from '../home/home';
import { signedInPersonFrom, type SignedInPerson } from '../home/signed-in-person';
import type { AppSettings } from '../settings';
import { Launcher } from './launcher';

type Phase =
  | { name: 'checking' }
  | { name: 'signedOut'; waiting: boolean; failed: boolean }
  | { name: 'signedIn'; person: SignedInPerson };

const signedOutIdle: Phase = { name: 'signedOut', waiting: false, failed: false };

/** Who holds the device now: the launcher when nobody is signed in, the home when someone is. */
async function currentPerson(session: SignInSession): Promise<SignedInPerson> {
  const person = signedInPersonFrom(await session.accessToken());
  if (person === null) {
    throw new Error('The access token does not say who is signed in.');
  }
  return person;
}

export function FieldSession({
  session,
  settings,
}: {
  session: SignInSession;
  settings: AppSettings;
}) {
  const [phase, setPhase] = useState<Phase>({ name: 'checking' });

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
    session.signOut().then(() => setPhase(signedOutIdle));
  };

  if (phase.name === 'checking') {
    return (
      <FloorFrame titleKey="shell.header.brand" statusKey="shell.connection.online">
        {null}
      </FloorFrame>
    );
  }
  if (phase.name === 'signedIn') {
    return <Home person={phase.person} onSignOut={signOut} />;
  }
  return (
    <Launcher device={settings} onSignIn={signIn} waiting={phase.waiting} failed={phase.failed} />
  );
}
