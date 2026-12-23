import { useCallback, useRef, useState } from 'react';
import {
  SignInError,
  SignInErrorCode,
  readFloorDevice,
  type DeviceCredentialStore,
  type FloorDevice,
} from '@loomtiq/mobile-kit';

/** What this handheld is to the sign-in service, as far as the app knows now. */
export type FloorDeviceState =
  | { name: 'reading' }
  | { name: 'notEnrolled'; reason: 'neverEnrolled' | 'refused' | 'storeFailed' }
  | { name: 'enrolled'; credential: string; device: FloorDevice }
  /** It holds a credential, but the service has not answered for it since the app started. */
  | { name: 'notRead'; credential: string };

export interface UseFloorDeviceInput {
  store: DeviceCredentialStore;
  issuer: string;
}

export function isDeviceRefused(error: unknown): boolean {
  return error instanceof SignInError && error.code === SignInErrorCode.deviceRefused;
}

/** The credential in the store, asked for at the service. */
async function readEnrolment({ store, issuer }: UseFloorDeviceInput): Promise<FloorDeviceState> {
  let saved;
  try {
    saved = await store.read();
  } catch {
    return { name: 'notEnrolled', reason: 'storeFailed' };
  }
  if (saved === null) {
    return { name: 'notEnrolled', reason: 'neverEnrolled' };
  }
  const credential = saved.secret;
  try {
    const device = await readFloorDevice({ issuer, deviceCredential: credential });
    return { name: 'enrolled', credential, device };
  } catch (error) {
    // The refused credential stays in the store: a new one overwrites it, and nothing else uses it.
    return isDeviceRefused(error)
      ? { name: 'notEnrolled', reason: 'refused' }
      : { name: 'notRead', credential };
  }
}

/**
 * This device's enrolment. `readAgain` asks the service once more; when that gets no answer, the
 * last good one stays. `keepEnrolment` takes a credential the enrolment screen has just stored.
 */
export function useFloorDevice({ store, issuer }: UseFloorDeviceInput) {
  const [state, setState] = useState<FloorDeviceState>({ name: 'reading' });
  // An older read that ends after a newer one, or after an enrolment, is dropped.
  const latestRead = useRef(0);

  const readAgain = useCallback(async () => {
    latestRead.current += 1;
    const thisRead = latestRead.current;
    const found = await readEnrolment({ store, issuer });
    if (thisRead !== latestRead.current) {
      return;
    }
    setState((known) => (found.name === 'notRead' && known.name === 'enrolled' ? known : found));
  }, [store, issuer]);

  const keepEnrolment = useCallback((credential: string, device: FloorDevice) => {
    latestRead.current += 1;
    setState({ name: 'enrolled', credential, device });
  }, []);

  return { state, readAgain, keepEnrolment };
}
