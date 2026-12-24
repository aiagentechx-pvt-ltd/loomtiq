import type { DeliveryStatus, ErrorClass } from '@loomtiq/contracts';

const DATA_TRIES_MAX = 3;
/** Spreads the retries of deliveries that failed together: plus or minus 20%. */
const JITTER = 0.2;
const MS_PER_SECOND = 1_000;
export const MS_PER_MINUTE = 60_000;

export interface FailedTry {
  readonly errorClass: ErrorClass;
  /** Found by loomtiq before anything was sent. The same try would fail the same way. */
  readonly foundBeforeSending: boolean;
  /** The wait the external system asked for. */
  readonly retryAfterSeconds: number | null;
  /** False when nothing can tell whether the document arrived. */
  readonly arrivalCanBeLookedUp: boolean;
}

/** Data failures since a person last retried it, and failures in a row because the system was down, throttled or unsure. */
export interface RetryCounts {
  readonly dataTries: number;
  readonly transientFailures: number;
}

export interface NextTry extends RetryCounts {
  readonly status: Extract<DeliveryStatus, 'waiting' | 'held' | 'error'>;
  /** How long the delivery waits for its next try. Null when a person has to act. */
  readonly waitMs: number | null;
}

interface WaitList {
  readonly waitsMinutes: readonly number[];
  /** From 0 up to 1, as `Math.random` gives it. */
  readonly random: number;
}

/** The wait for this failure in a row. The last one of the list repeats. */
function listedWaitMs(failures: number, { waitsMinutes, random }: WaitList): number {
  const waitMinutes = waitsMinutes[Math.min(failures, waitsMinutes.length) - 1];
  if (waitMinutes === undefined) {
    throw new Error(`No wait for failure ${failures} in a list of ${waitsMinutes.length}.`);
  }
  const spread = 1 + JITTER * (2 * random - 1);
  return Math.round(waitMinutes * MS_PER_MINUTE * spread);
}

function afterDataFailure(failed: FailedTry, counts: RetryCounts, waits: WaitList): NextTry {
  const next = { dataTries: counts.dataTries + 1, transientFailures: 0 };
  if (failed.foundBeforeSending || next.dataTries >= DATA_TRIES_MAX) {
    return { ...next, status: 'error', waitMs: null };
  }
  return { ...next, status: 'waiting', waitMs: listedWaitMs(next.dataTries, waits) };
}

function afterTransientFailure(
  { retryAfterSeconds }: FailedTry,
  counts: RetryCounts,
  waits: WaitList,
): NextTry {
  const transientFailures = counts.transientFailures + 1;
  const waitMs =
    retryAfterSeconds === null
      ? listedWaitMs(transientFailures, waits)
      : retryAfterSeconds * MS_PER_SECOND;
  return { ...counts, transientFailures, status: 'waiting', waitMs };
}

/**
 * What happens to a delivery after a try that failed (design/integration-design.md section 10).
 * One difference: a data failure found before sending stops at once, because ADR-0012 (amendment of
 * 21 December, point 6) says it is not repeated blindly.
 */
export function planNextTry(failed: FailedTry, counts: RetryCounts, waits: WaitList): NextTry {
  switch (failed.errorClass) {
    case 'data':
      return afterDataFailure(failed, counts, waits);
    case 'period_closed':
      return { ...counts, transientFailures: 0, status: 'held', waitMs: null };
    case 'unknown_outcome':
      return failed.arrivalCanBeLookedUp
        ? afterTransientFailure(failed, counts, waits)
        : {
            ...counts,
            transientFailures: counts.transientFailures + 1,
            status: 'held',
            waitMs: null,
          };
    case 'throttled':
    case 'system_down':
      return afterTransientFailure(failed, counts, waits);
  }
}
