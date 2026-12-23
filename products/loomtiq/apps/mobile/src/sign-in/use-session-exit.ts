import { useCallback, useRef } from 'react';
import type { PushRegistration, SignInSession } from '@loomtiq/mobile-kit';
import type { ConnectionReport } from '../connection/use-connection';
import type { SessionLimits } from './idle-timer';
import { endStoredSession, signedOutIdle, type Phase } from './session-phase';
import { useActivityReports } from './use-activity-reports';
import { useSessionLimit, type SignOutResult } from './use-session-limit';

interface SessionExitOptions {
  push: PushRegistration;
  session: SignInSession;
  report: ConnectionReport;
  resetRoutes: () => void;
  changePhase: (next: Phase) => void;
  signedIn: boolean;
  /** The device is enrolled, so the sign-in service has an idle time for its sessions. */
  enrolled: boolean;
  limits: SessionLimits;
}

/**
 * The way out of a session: the Sign out button, the idle time and the longest time. One sign-out runs at a time,
 * because an overdue timer, a return from the background and the button can meet. `sessionStarted`
 * opens the way for the next one. `touch` restarts the idle time, here and at the sign-in service, and `warning` says that a sign-out is near. `clearSession` ends whatever
 * session is stored, with no change of screen.
 */
export function useSessionExit(options: SessionExitOptions) {
  const { push, session, report, resetRoutes, changePhase, signedIn, enrolled, limits } = options;
  const ending = useRef(false);
  const sessionStarted = () => {
    ending.current = false;
  };
  const clearSession = () => endStoredSession(push, session);
  /** After a failed step the person stays signed in and can try again. */
  const endSession = async (signedOutPhase: Phase): Promise<SignOutResult> => {
    if (ending.current) {
      return 'busy';
    }
    ending.current = true;
    try {
      await clearSession();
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
  const { touch: restartIdleTime, warning } = useSessionLimit({
    active: signedIn,
    limits,
    signOut: (reason) =>
      endSession({ ...signedOutIdle, ended: { reason, idleMinutes: limits.idleMinutes } }),
  });
  const activitySeen = useActivityReports({ active: signedIn && enrolled, session });
  const touch = useCallback(() => {
    const running = restartIdleTime();
    if (running) {
      activitySeen();
    }
    return running;
  }, [restartIdleTime, activitySeen]);
  const onSessionRefused = () => {
    void endSession({
      ...signedOutIdle,
      ended: { reason: 'refused', idleMinutes: limits.idleMinutes },
    });
  };
  return { signOut, onSessionRefused, touch, warning, sessionStarted, clearSession };
}
