import type { FloorPerson, SignInSession } from '@loomtiq/mobile-kit';
import { signedInPersonFrom, type SignedInPerson } from '../home/signed-in-person';
import type { SignOutReason } from './idle-timer';

export interface SessionEnded {
  reason: SignOutReason;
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

/** Who holds the device now: the launcher when nobody is signed in, the home when someone is. */
export async function currentPerson(session: SignInSession): Promise<SignedInPerson> {
  const person = signedInPersonFrom(await session.accessToken());
  if (person === null) {
    throw new Error('The access token does not say who is signed in.');
  }
  return person;
}
