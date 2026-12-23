import type { FloorPerson } from '@loomtiq/mobile-kit';

/** A badge the sign-in service issued starts with this (`platform/iam/src/badge.ts`); the rest is a secret. */
const ISSUED_BADGE_PREFIX = 'lq1.';
const badgeSecretPattern = /^[A-Za-z0-9_-]+$/;
/** The most characters an employee code has; an issued badge is shorter. */
export const EMPLOYEE_CODE_LIMIT = 64;
/** The shape the sign-in service gives an employee code (`platform/iam/src/login.ts`). */
const employeeCodePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export type BadgeReading =
  | { kind: 'person'; person: FloorPerson }
  /** An employee-code badge on a device whose policy takes no employee codes. */
  | { kind: 'notAllowed' }
  | { kind: 'notABadge' };

/** Who a scanned code names: the holder of an issued badge, or the person with that employee code. */
export function readBadge(code: string, policy: { codePinAllowed: boolean }): BadgeReading {
  // Never read as an employee code: it would be shown on the screen, and an issued badge is a secret.
  if (code.startsWith(ISSUED_BADGE_PREFIX)) {
    return badgeSecretPattern.test(code.slice(ISSUED_BADGE_PREFIX.length))
      ? { kind: 'person', person: { badgeToken: code } }
      : { kind: 'notABadge' };
  }
  // A badge scanned behind typed text, or by a scanner with Caps Lock on: also a secret.
  if (code.toLowerCase().includes(ISSUED_BADGE_PREFIX)) {
    return { kind: 'notABadge' };
  }
  if (code.length > EMPLOYEE_CODE_LIMIT || !employeeCodePattern.test(code)) {
    return { kind: 'notABadge' };
  }
  return policy.codePinAllowed
    ? { kind: 'person', person: { employeeCode: code } }
    : { kind: 'notAllowed' };
}
