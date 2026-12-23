import { useCallback, useEffect, useRef } from 'react';
import type { SignInSession } from '@loomtiq/mobile-kit';
import { createActivityReporter } from './activity-reporter';

const NOBODY_TO_REPORT = () => undefined;

export interface UseActivityReportsInput {
  /** Someone is signed in on an enrolled device. */
  active: boolean;
  session: SignInSession;
}

/**
 * Tells the sign-in service that the person is working, so that its idle time agrees with the one
 * of this app (`useSessionLimit`). Call the answer at each touch and scan; it does nothing while
 * `active` is false, and nothing of one person is reported for the next.
 */
export function useActivityReports({ active, session }: UseActivityReportsInput): () => void {
  const activitySeen = useRef<() => void>(NOBODY_TO_REPORT);
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const reporter = createActivityReporter((activeAt) => session.reportActivity(activeAt));
    activitySeen.current = reporter.activitySeen;
    return () => {
      activitySeen.current = NOBODY_TO_REPORT;
      reporter.stop();
    };
  }, [active, session]);
  return useCallback(() => activitySeen.current(), []);
}
