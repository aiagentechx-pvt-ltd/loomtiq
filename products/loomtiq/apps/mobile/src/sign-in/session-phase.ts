import type {
  DeviceCredentialStore,
  FloorPerson,
  PushRegistration,
  SignInSession,
} from '@loomtiq/mobile-kit';
import { signedInPersonFrom, type SignedInPerson } from '../home/signed-in-person';
import type { SignOutReason } from './idle-timer';

export interface SessionEnded {
  /** `refused`: the sign-in service no longer accepts the session. */
  reason: SignOutReason | 'refused';
  /** The idle time that was in force. */
  idleMinutes: number;
}

export type SignedOutPhase = {
  name: 'signedOut';
  waiting: boolean;
  failed: boolean;
  /** Why the app signed the last person out by itself. */
  ended?: SessionEnded;
};

export type Phase =
  | { name: 'checking' }
  | SignedOutPhase
  | { name: 'enrolling' }
  /** A person types their employee ID, for the PIN step after it. */
  | { name: 'typingCode' }
  /** A person is named and has to enter their PIN. `shownName` is left out after a badge. */
  | { name: 'pin'; person: FloorPerson; shownName?: string }
  /** A temporary PIN was right: the person has to choose their own. */
  | { name: 'settingPin'; changeTicket: string }
  | { name: 'signedIn'; person: SignedInPerson };

export const signedOutIdle: SignedOutPhase = { name: 'signedOut', waiting: false, failed: false };

/** The person the stored session belongs to; fails when there is none. */
export async function currentPerson(session: SignInSession): Promise<SignedInPerson> {
  const person = signedInPersonFrom(await session.accessToken());
  if (person === null) {
    throw new Error('The access token does not say who is signed in.');
  }
  return person;
}

/** The device token is removed while the access token still works, so the session ends after it. */
export async function endStoredSession(
  push: PushRegistration,
  session: SignInSession,
): Promise<void> {
  await push.stop();
  await session.signOut();
}

export interface PhaseAtStartInput {
  session: SignInSession;
  deviceStore: DeviceCredentialStore;
  push: PushRegistration;
}

/**
 * Where a started app opens. A saved session goes on, but not on an enrolled device: others use it
 * too, and nobody knows how long it lay there. A refused refresh or an empty vault gives the launcher.
 */
export async function phaseAtStart(input: PhaseAtStartInput): Promise<Phase> {
  const { session, deviceStore, push } = input;
  try {
    if ((await deviceStore.read()) !== null) {
      await endStoredSession(push, session);
      return signedOutIdle;
    }
    return { name: 'signedIn', person: await currentPerson(session) };
  } catch {
    // A session that could not be ended here is ended before the next sign-in with a PIN (`sendPin`).
    return signedOutIdle;
  }
}
