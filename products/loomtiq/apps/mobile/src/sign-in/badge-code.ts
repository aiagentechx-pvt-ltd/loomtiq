import type { FloorPerson } from '@loomtiq/mobile-kit';

/** A badge the sign-in service issued starts with this; the rest is a secret. */
const ISSUED_BADGE_PREFIX = 'lq1.';
const issuedBadgePattern = /^lq1\.[A-Za-z0-9_-]+$/;
/** The shape the sign-in service gives an employee code. */
const employeeCodePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export type BadgeReading =
  | { kind: 'person'; person: FloorPerson }
  /** An employee-code badge on a device whose policy takes no employee codes. */
  | { kind: 'notAllowed' }
  | { kind: 'notABadge' };

/** Who a scanned code names: the holder of an issued badge, or the person with that employee code. */
export function readBadge(code: string, codePinAllowed: boolean): BadgeReading {
  // Never read as an employee code: it would be shown on the screen, and an issued badge is a secret.
  if (code.startsWith(ISSUED_BADGE_PREFIX)) {
    return issuedBadgePattern.test(code)
      ? { kind: 'person', person: { badgeToken: code } }
      : { kind: 'notABadge' };
  }
  if (!employeeCodePattern.test(code)) {
    return { kind: 'notABadge' };
  }
  return codePinAllowed
    ? { kind: 'person', person: { employeeCode: code } }
    : { kind: 'notAllowed' };
}
