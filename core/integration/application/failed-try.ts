import { planNextTry, type FailedTry } from '../domain/retry-plan';
import type { NewAttempt } from '../infra/delivery-attempt-repository';
import type { DeliveryRow } from '../infra/delivery-repository';
import { storedMessage } from './stored-message';

/** A failed try, with what its attempt keeps. */
export interface TryFailure extends FailedTry {
  readonly message: string;
  readonly startedAt: Date;
  /** Where it went, or would have gone. */
  readonly sandbox: boolean;
}

/** A delivery after a try, and the attempt that tells of it. */
export interface TriedDelivery {
  readonly after: DeliveryRow;
  readonly attempt: NewAttempt;
}

/** The delivery after a try that failed, by the retry plan, and the attempt that says why. */
export function failTry(
  before: DeliveryRow,
  failure: TryFailure,
  { at, waitsMinutes }: { readonly at: Date; readonly waitsMinutes: readonly number[] },
): TriedDelivery {
  const { errorClass, foundBeforeSending, sandbox, startedAt } = failure;
  const { waitMs, ...next } = planNextTry(failure, before, { waitsMinutes, random: Math.random() });
  const message = storedMessage(failure.message);
  const attemptNumber = before.attemptCount + 1;
  return {
    after: {
      ...before,
      ...next,
      version: before.version + 1,
      attemptCount: attemptNumber,
      nextAttemptAt: waitMs === null ? null : new Date(at.getTime() + waitMs),
      leaseUntil: null,
      errorClass,
      errorMessage: message,
    },
    attempt: {
      deliveryId: before.id,
      attemptNumber,
      trigger: before.attemptCount === 0 ? 'first_try' : 'retry',
      startedAt,
      finishedAt: at,
      outcome: errorClass === 'unknown_outcome' ? 'unknown_outcome' : 'failed',
      errorClass,
      message,
      sandbox,
      payload: foundBeforeSending ? null : before.record,
    },
  };
}
