import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { FloorDeviceState } from '../enrolment/use-floor-device';
import type { AppSettings } from '../settings';
import { checkSession, type SessionLimits, type SignOutReason } from './idle-timer';

/** For a device that is not enrolled: it has no policy. */
const DEFAULT_WARN_SECONDS = 60;
const RETRY_MILLISECONDS = 60_000;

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
 * background past it, and says when to warn. `touch` restarts the idle time; it cannot save a
 * session that is over already. A client timer for a shared device: the sign-in service has its own
 * limits. After a sign-out that failed it tries again.
 */
export function useSessionLimit({ active, limits, signOut }: UseSessionLimitInput) {
  const [warning, setWarning] = useState<SignOutReason>();
  const times = useRef({ signedInAt: 0, touchedAt: 0 });
  const latest = useRef({ limits, signOut });
  latest.current = { limits, signOut };
  const checkNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    times.current = { signedInAt: Date.now(), touchedAt: Date.now() };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const checkAt = (instant: number) => {
      clearTimeout(timer);
      timer = setTimeout(check, Math.max(0, instant - Date.now()));
    };
    function check() {
      const found = checkSession(latest.current.limits, times.current, Date.now());
      setWarning(found.kind === 'warning' ? found.reason : undefined);
      if (found.kind === 'over') {
        void endSession(found.reason);
        return;
      }
      checkAt(found.nextCheckAt);
    }
    async function endSession(reason: SignOutReason) {
      clearTimeout(timer);
      const result = await latest.current.signOut(reason);
      if (result !== 'signedOut' && !stopped) {
        checkAt(Date.now() + RETRY_MILLISECONDS);
      }
    }
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        check();
      }
    });
    checkNow.current = check;
    check();
    return () => {
      stopped = true;
      checkNow.current = () => undefined;
      clearTimeout(timer);
      appState.remove();
      setWarning(undefined);
    };
  }, [active]);

  const touch = useCallback(() => {
    if (checkSession(latest.current.limits, times.current, Date.now()).kind !== 'over') {
      times.current.touchedAt = Date.now();
    }
    checkNow.current();
  }, []);

  return { warning, touch };
}
