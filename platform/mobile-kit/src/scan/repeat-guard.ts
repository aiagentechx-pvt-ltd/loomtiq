/** How long the same code is held back after it is reported. A camera reads one label many times a second. */
export const REPEAT_WINDOW_MS = 1500;

export interface RepeatGuard {
  /** True when the code should be reported: it differs from the last one, or the window since it was reported has passed. */
  shouldReport(code: string, nowMs: number): boolean;
}

export function createRepeatGuard(windowMs: number = REPEAT_WINDOW_MS): RepeatGuard {
  let lastCode: string | null = null;
  let lastReportedAtMs = 0;
  return {
    shouldReport(code, nowMs) {
      const isRepeat = code === lastCode && nowMs - lastReportedAtMs < windowMs;
      if (isRepeat) {
        return false;
      }
      lastCode = code;
      lastReportedAtMs = nowMs;
      return true;
    },
  };
}
