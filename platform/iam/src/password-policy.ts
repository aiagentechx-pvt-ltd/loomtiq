/**
 * Password rules in one place. The values that a customer can change (`minLength`, the character
 * rules, `historyCount`, `temporaryHours`) are policy values read through `resolvePolicy`;
 * `PASSWORD_POLICY` holds their global defaults and the limits that are not configurable.
 */
export const PASSWORD_POLICY = {
  minLength: 8,
  maxLength: 128,
  /** How long a temporary password stays usable. */
  temporaryPasswordTtlMs: 24 * 60 * 60 * 1000,
  /** How long the "set a new password" step may take after a temporary sign-in. */
  changeTicketTtlMs: 15 * 60 * 1000,
} as const;

/** The rules a new password must meet, as the effective policy sets them. */
export interface PasswordRules {
  minLength: number;
  upper: boolean;
  lower: boolean;
  digit: boolean;
  special: boolean;
}

export type PasswordIssue =
  | 'too-short'
  | 'too-long'
  | 'no-upper'
  | 'no-lower'
  | 'no-digit'
  | 'no-special'
  | 'same-as-temporary'
  | 'same-as-current'
  | 'recently-used';

/** What a new password is compared with. Each flag is the result of a hash check. */
export interface PasswordReuse {
  /** The new password equals the temporary one it replaces. */
  sameAsTemporary?: boolean;
  /** The new password equals the password it replaces. */
  sameAsCurrent?: boolean;
  /** The new password equals one of the last `historyCount` passwords. */
  inHistory?: boolean;
}

const UPPER = /\p{Lu}/u;
const LOWER = /\p{Ll}/u;
const DIGIT = /\p{Nd}/u;
/** Anything that is not a letter, a digit, a mark or a space. */
const SPECIAL = /[^\p{L}\p{N}\p{M}\s]/u;

/** Every rule the password does not meet, in a fixed order. Empty when it meets them all. */
export function checkNewPassword(input: {
  password: string;
  rules: PasswordRules;
  reuse?: PasswordReuse;
}): PasswordIssue[] {
  const { password, rules, reuse } = input;
  const issues: PasswordIssue[] = [];
  if (password.length < rules.minLength) {
    issues.push('too-short');
  }
  if (password.length > PASSWORD_POLICY.maxLength) {
    issues.push('too-long');
  }
  if (rules.upper && !UPPER.test(password)) {
    issues.push('no-upper');
  }
  if (rules.lower && !LOWER.test(password)) {
    issues.push('no-lower');
  }
  if (rules.digit && !DIGIT.test(password)) {
    issues.push('no-digit');
  }
  if (rules.special && !SPECIAL.test(password)) {
    issues.push('no-special');
  }
  if (reuse?.sameAsTemporary) {
    issues.push('same-as-temporary');
  }
  if (reuse?.sameAsCurrent) {
    issues.push('same-as-current');
  }
  if (reuse?.inHistory) {
    issues.push('recently-used');
  }
  return issues;
}

/** The text of each rule, for the person who has to meet it. Stays in IAM, which has no translation catalogue. */
export function passwordIssueMessage(issue: PasswordIssue, rules: PasswordRules): string {
  switch (issue) {
    case 'too-short':
      return `The password must be at least ${rules.minLength} characters.`;
    case 'too-long':
      return `The password must be at most ${PASSWORD_POLICY.maxLength} characters.`;
    case 'no-upper':
      return 'The password needs an upper-case letter.';
    case 'no-lower':
      return 'The password needs a lower-case letter.';
    case 'no-digit':
      return 'The password needs a digit.';
    case 'no-special':
      return 'The password needs a special character.';
    case 'same-as-temporary':
      return 'Choose a password different from the temporary one.';
    case 'same-as-current':
      return 'Choose a password different from your current one.';
    case 'recently-used':
      return 'Choose a password you have not used recently.';
  }
}
