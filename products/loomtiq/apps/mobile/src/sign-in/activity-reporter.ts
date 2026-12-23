const MILLISECONDS_PER_SECOND = 1000;
/**
 * The shortest time between two reports. It has to stay well under the 60 seconds that the sign-in
 * service waits after the idle time (`IDLE_GRACE_SECONDS` in `platform/iam`), and be longer than a
 * report may take.
 */
export const REPORT_PAUSE_MILLISECONDS = 30 * MILLISECONDS_PER_SECOND;

/**
 * Passes the time of a person's last activity on to the sign-in service: the first one at once,
 * then at most one report per pause, with the newest activity. A report that failed goes again
 * after the pause, with the time of its own activity.
 */
export function createActivityReporter(report: (activeAt: Date) => Promise<void>) {
  let notReported: Date | undefined;
  let pause: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const sendAfterPause = () => {
    pause = undefined;
    if (notReported !== undefined) {
      send(notReported);
    }
  };
  function send(activeAt: Date) {
    notReported = undefined;
    pause = setTimeout(sendAfterPause, REPORT_PAUSE_MILLISECONDS);
    report(activeAt).catch(() => {
      // The person need not know: only the sign-in service's refusal of a refresh signs them out.
      notReported ??= activeAt;
    });
  }
  return {
    activitySeen: () => {
      if (stopped) {
        return;
      }
      notReported = new Date();
      if (pause === undefined) {
        send(notReported);
      }
    },
    stop: () => {
      stopped = true;
      clearTimeout(pause);
    },
  };
}
