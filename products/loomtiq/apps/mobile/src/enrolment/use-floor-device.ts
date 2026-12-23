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
  | { name: 'enrolled'; device: FloorDevice }
  /** A device code is stored, but the service has not answered for it since the app started. */
  | { name: 'notRead' };

export interface UseFloorDeviceInput {
  store: DeviceCredentialStore;
  issuer: string;
}

export function isDeviceRefused(error: unknown): boolean {
  return error instanceof SignInError && error.code === SignInErrorCode.deviceRefused;
}

/** The device code in the store, checked with the service. */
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
  try {
    const device = await readFloorDevice({ issuer, deviceCredential: saved.secret });
    return { name: 'enrolled', device };
  } catch (error) {
    // The refused device code stays in the store: a new one overwrites it, and nothing else uses it.
    return isDeviceRefused(error)
      ? { name: 'notEnrolled', reason: 'refused' }
      : { name: 'notRead' };
  }
}

/**
 * This device's enrolment. `readAgain` asks the service once more and returns what that read
 * found; when it gets no answer, `state` keeps the last good one. `dropRead` ignores a read that has
 * not ended. `keepEnrolment` is for a device code the enrolment screen has just stored.
 */
export function useFloorDevice({ store, issuer }: UseFloorDeviceInput) {
  const [state, setState] = useState<FloorDeviceState>({ name: 'reading' });
  // An older read that ends after a newer one, or after an enrolment, is dropped.
  const latestRead = useRef(0);

  const readAgain = useCallback(async () => {
    latestRead.current += 1;
    const thisRead = latestRead.current;
    const found = await readEnrolment({ store, issuer });
    if (thisRead === latestRead.current) {
      setState((known) => (found.name === 'notRead' && known.name === 'enrolled' ? known : found));
    }
    return found;
  }, [store, issuer]);

  const dropRead = useCallback(() => {
    latestRead.current += 1;
  }, []);

  const keepEnrolment = useCallback((device: FloorDevice) => {
    latestRead.current += 1;
    setState({ name: 'enrolled', device });
  }, []);

  return { state, readAgain, dropRead, keepEnrolment };
}
