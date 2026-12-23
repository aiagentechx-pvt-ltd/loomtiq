import {
  SignInErrorCode,
  type DeviceCredentialStore,
  type FloorPerson,
  type SignInSession,
} from '@loomtiq/mobile-kit';
import type { FloorDeviceState } from '../enrolment/use-floor-device';
import type { SignedInPerson } from '../home/signed-in-person';
import { hasSignInErrorCode, newPinProblem, signInProblem, type PinProblem } from './pin-problem';
import { currentPerson, signedOutIdle, type Phase } from './session-phase';

export interface FloorSignInOptions {
  session: SignInSession;
  deviceStore: DeviceCredentialStore;
  /** Ends a session that a start-up without network left on the device, and its push. */
  clearSession: () => Promise<void>;
  readDeviceAgain: () => Promise<FloorDeviceState>;
  showHome: (person: SignedInPerson) => void;
  changePhase: (next: Phase) => void;
}

/** What to say after a new PIN was sent and the person is not signed in. */
export type NewPinOutcome = { kind: 'problem'; problem: PinProblem } | { kind: 'maybeSet' };

export interface FloorSignIn {
  /** Ends in the home, the set-PIN step or the launcher, or gives back the problem to show. */
  sendPin(person: FloorPerson, pin: string): Promise<PinProblem | undefined>;
  /** Ends in the home or the launcher, or gives back what to say. */
  sendNewPin(changeTicket: string, newPin: string): Promise<NewPinOutcome | undefined>;
}

/** Signs a person in at an enrolled device, with a PIN. */
export function createFloorSignIn(options: FloorSignInOptions): FloorSignIn {
  return {
    sendPin: (person, pin) => sendPin(options, person, pin),
    sendNewPin: (changeTicket, newPin) => sendNewPin(options, changeTicket, newPin),
  };
}

async function sendPin(
  options: FloorSignInOptions,
  person: FloorPerson,
  pin: string,
): Promise<PinProblem | undefined> {
  const { session, clearSession, readDeviceAgain, changePhase } = options;
  const deviceCredential = await readDeviceCode(options.deviceStore);
  if (deviceCredential === undefined) {
    changePhase(signedOutIdle);
    return undefined;
  }
  try {
    // Before the sign-in: it ends the older session, and stopping push needs that one's token.
    await clearSession();
    const result = await session.signInOnDevice({ deviceCredential, person, pin });
    if (result.kind === 'must-change-pin') {
      changePhase({ name: 'settingPin', changeTicket: result.changeTicket });
      return undefined;
    }
    await showPersonAtHome(options);
    return undefined;
  } catch (error) {
    // The service answers a revoked device like a wrong PIN, so the device asks about itself.
    if (
      hasSignInErrorCode(error, SignInErrorCode.invalidLogin) &&
      (await readDeviceAgain()).name === 'notEnrolled'
    ) {
      changePhase(signedOutIdle);
      return undefined;
    }
    return signInProblem(error);
  }
}

async function sendNewPin(
  options: FloorSignInOptions,
  changeTicket: string,
  newPin: string,
): Promise<NewPinOutcome | undefined> {
  const { session, readDeviceAgain, changePhase } = options;
  const deviceCredential = await readDeviceCode(options.deviceStore);
  if (deviceCredential === undefined) {
    changePhase(signedOutIdle);
    return undefined;
  }
  try {
    await session.setPinOnDevice({ deviceCredential, changeTicket, newPin });
  } catch (error) {
    if (hasSignInErrorCode(error, SignInErrorCode.pinResultUnknown)) {
      return { kind: 'maybeSet' };
    }
    if (hasSignInErrorCode(error, SignInErrorCode.pinWrongLength)) {
      // The policy changed after this device was read: the pad takes the new length from it.
      const device = await readDeviceAgain();
      if (device.name === 'notEnrolled') {
        changePhase(signedOutIdle);
        return undefined;
      }
    }
    return { kind: 'problem', problem: newPinProblem(error) };
  }
  try {
    await showPersonAtHome(options);
    return undefined;
  } catch {
    // The PIN is set and only the sign-in failed: the person signs in with it on the launcher.
    return { kind: 'maybeSet' };
  }
}

/**
 * The device code, read when it is sent so that no state holds it. Undefined when it is gone or
 * cannot be read: the caller then shows the launcher, which reads the store again and says which.
 */
async function readDeviceCode(store: DeviceCredentialStore): Promise<string | undefined> {
  try {
    return (await store.read())?.secret;
  } catch {
    return undefined;
  }
}

async function showPersonAtHome({ session, showHome }: FloorSignInOptions): Promise<void> {
  let person;
  try {
    person = await currentPerson(session);
  } catch (error) {
    // Tokens nobody can be named from must not stay for the next person.
    await session.signOut();
    throw error;
  }
  showHome(person);
}
