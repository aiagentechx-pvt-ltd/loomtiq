/** How long the same code is held back after it is reported. A camera reads one label many times a second. */
export const REPEAT_WINDOW_MS = 1500;

export interface RepeatGuard {
  /** True when the code should be reported: it was not reported within the window before `nowMs`. */
  shouldReport(code: string, nowMs: number): boolean;
}

export function createRepeatGuard(): RepeatGuard {
  const reportedAtMsByCode = new Map<string, number>();
  return {
    shouldReport(code, nowMs) {
      for (const [reportedCode, reportedAtMs] of reportedAtMsByCode) {
        if (nowMs - reportedAtMs >= REPEAT_WINDOW_MS) {
          reportedAtMsByCode.delete(reportedCode);
        }
      }
      if (reportedAtMsByCode.has(code)) {
        return false;
      }
      reportedAtMsByCode.set(code, nowMs);
      return true;
    },
  };
}
