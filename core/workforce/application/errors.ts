import { WriteError, WriteErrorCode, writeErrorMessage, isUniqueViolation } from '@loomtiq/write';
import { WorkforceRuleError } from '../domain/rules';

export function notFound(): WriteError {
  return new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
}

export function invalidField(field: string, message: string): WriteError {
  return new WriteError(WriteErrorCode.invalid, writeErrorMessage(WriteErrorCode.invalid), {
    fields: [{ field, message }],
  });
}

/** A rule with a field becomes a field error. One without a field is the form message. */
export function fromRule(error: WorkforceRuleError): WriteError {
  if (error.field) {
    return invalidField(error.field, error.message);
  }
  return new WriteError(WriteErrorCode.invalid, error.message);
}

/** Run domain assertions and report a failed rule as a write error. */
export function enforce<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (error instanceof WorkforceRuleError) {
      throw fromRule(error);
    }
    throw error;
  }
}

/** The name of the constraint a unique violation names, when the driver gives it. */
export function violatedConstraint(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const record = current as { constraint?: unknown; message?: unknown; cause?: unknown };
    if (typeof record.constraint === 'string') {
      return record.constraint;
    }
    if (typeof record.message === 'string') {
      const match = /"([a-z_]+_uidx)"/.exec(record.message);
      if (match?.[1]) {
        return match[1];
      }
    }
    current = current instanceof Error ? current.cause : record.cause;
  }
  return undefined;
}

export function isConstraintViolation(error: unknown, constraint: string): boolean {
  return isUniqueViolation(error) && violatedConstraint(error) === constraint;
}
