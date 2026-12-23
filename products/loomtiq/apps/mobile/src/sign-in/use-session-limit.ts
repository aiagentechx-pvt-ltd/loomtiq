import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { DEFAULT_WARN_SECONDS } from '@loomtiq/mobile-kit';
import type { FloorDeviceState } from '../enrolment/use-floor-device';
import type { AppSettings } from '../settings';
import {
  MILLISECONDS_PER_MINUTE,
  checkSession,
  type SessionLimits,
  type SignOutReason,
} from './idle-timer';

const RETRY_MILLISECONDS = MILLISECONDS_PER_MINUTE;
/** How long a warning stays after the touch that answers it. */
const WARNING_STAYS_MILLISECONDS = 1000;
const NOBODY_TO_SIGN_OUT = () => true;

/** `busy` means another sign-out is already running, so this call did nothing. */
export type SignOutResult = 'signedOut' | 'failed' | 'busy';

/** The policy of an enrolled device, or the build's idle minutes with no longest time. */
export function sessionLimitsOf(
  enrolment: FloorDeviceState,
  settings: Pick<AppSettings, 'deviceIdleMinutes'>,
): SessionLimits {
  if (enrolment.name === 'enrolled') {
    return enrolment.device;
  }
  return { idleMinutes: settings.deviceIdleMinutes, warnSeconds: DEFAULT_WARN_SECONDS };
}

export interface UseSessionLimitInput {
  /** Someone is signed in. The limits count from the moment this turns true. */
  active: boolean;
  limits: SessionLimits;
  signOut: (reason: SignOutReason) => Promise<SignOutResult>;
}

/**
 * Signs the person out at the idle or the longest time, also when the app comes back from the
 * background past it, and says when to warn. A client timer for a shared device: the sign-in
 * service has its own limits.
 *
 * `touch` restarts the idle time and answers true. Once the session is over it cannot save it: it
 * tries the sign-out again and answers false, and what the person did must not count.
 */
export function useSessionLimit({ active, limits, signOut }: UseSessionLimitInput) {
  const [warning, setWarning] = useState<SignOutReason>();
  const latest = useRef({ limits, signOut });
  latest.current = { limits, signOut };
  const touchSession = useRef(NOBODY_TO_SIGN_OUT);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const watch = watchSession(latest, setWarning);
    touchSession.current = watch.touch;
    return () => {
      touchSession.current = NOBODY_TO_SIGN_OUT;
      watch.stop();
      setWarning(undefined);
    };
  }, [active]);

  const touch = useCallback(() => touchSession.current(), []);
  return { warning, touch };
}

/**
 * Times one session from now until `stop`. A touch only moves `touchedAt`: the timer that is set
 * already then runs `check`, which finds the new end and waits again.
 */
function watchSession(
  latest: { readonly current: Pick<UseSessionLimitInput, 'limits' | 'signOut'> },
  showWarning: (reason: SignOutReason | undefined) => void,
) {
  const times = { signedInAt: Date.now(), touchedAt: Date.now() };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nextCheckAt = 0;
  let warned = false;
  let stopped = false;

  const checkAt = (instant: number) => {
    clearTimeout(timer);
    nextCheckAt = instant;
    timer = setTimeout(check, Math.max(0, instant - Date.now()));
  };
  function check() {
    // A clock that was set back must not make the idle time longer.
    times.touchedAt = Math.min(times.touchedAt, Date.now());
    const found = checkSession(latest.current.limits, times, Date.now());
    warned = found.kind === 'warning';
    showWarning(found.kind === 'warning' ? found.reason : undefined);
    if (found.kind === 'over') {
      void signOutPerson(found.reason);
      return;
    }
    checkAt(found.nextCheckAt);
  }
  async function signOutPerson(reason: SignOutReason) {
    clearTimeout(timer);
    const result = await latest.current.signOut(reason);
    // After 'busy' too: the sign-out that is running can still fail.
    if (result !== 'signedOut' && !stopped) {
      checkAt(Date.now() + RETRY_MILLISECONDS);
    }
  }
  const touch = () => {
    if (checkSession(latest.current.limits, times, Date.now()).kind === 'over') {
      check();
      return false;
    }
    times.touchedAt = Date.now();
    if (warned) {
      // Not at once: the screen grows when the warning goes, and would move under the finger.
      checkAt(Math.min(nextCheckAt, Date.now() + WARNING_STAYS_MILLISECONDS));
    }
    return true;
  };

  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      check();
    }
  });
  check();
  return {
    touch,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      appState.remove();
    },
  };
}
