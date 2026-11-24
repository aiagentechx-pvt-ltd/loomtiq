import {
  checkNewPassword,
  PASSWORD_POLICY,
  passwordIssueMessage,
  type PasswordRules,
} from './password-policy.js';

const defaults: PasswordRules = {
  minLength: PASSWORD_POLICY.minLength,
  upper: false,
  lower: false,
  digit: false,
  special: false,
};
const strict: PasswordRules = {
  minLength: 12,
  upper: true,
  lower: true,
  digit: true,
  special: true,
};

describe('checkNewPassword', () => {
  it('accepts a password of the minimum length when no other rule is on', () => {
    expect(
      checkNewPassword({ password: 'x'.repeat(PASSWORD_POLICY.minLength), rules: defaults }),
    ).toEqual([]);
  });

  it('keeps the old behaviour by default: length and reuse only', () => {
    expect(checkNewPassword({ password: 'alllowercase', rules: defaults })).toEqual([]);
    expect(checkNewPassword({ password: 'short', rules: defaults })).toEqual(['too-short']);
    expect(
      checkNewPassword({
        password: 'x'.repeat(PASSWORD_POLICY.maxLength + 1),
        rules: defaults,
      }),
    ).toEqual(['too-long']);
    expect(
      checkNewPassword({
        password: 'long-enough-1',
        rules: defaults,
        reuse: { sameAsTemporary: true },
      }),
    ).toEqual(['same-as-temporary']);
  });

  it('reads the minimum length from the rules', () => {
    const rules = { ...defaults, minLength: 12 };
    expect(checkNewPassword({ password: 'a'.repeat(11), rules })).toEqual(['too-short']);
    expect(checkNewPassword({ password: 'a'.repeat(12), rules })).toEqual([]);
  });

  it.each([
    ['upper', 'lowercase1!lowercase', 'no-upper'],
    ['lower', 'UPPERCASE1!UPPERCASE', 'no-lower'],
    ['digit', 'NoDigitsHere!!Here', 'no-digit'],
    ['special', 'NoSpecial1NoSpecial1', 'no-special'],
  ])('enforces the %s rule only when it is on', (name, password, issue) => {
    expect(checkNewPassword({ password, rules: strict })).toEqual([issue]);
    expect(checkNewPassword({ password, rules: { ...strict, [name]: false } })).toEqual([]);
  });

  it('accepts a password that meets every rule', () => {
    expect(checkNewPassword({ password: 'Correct-Horse-9', rules: strict })).toEqual([]);
  });

  it('does not count a space as a special character, and counts an underscore', () => {
    const rules = { ...strict, minLength: 8 };
    expect(checkNewPassword({ password: 'Spaces 1 Spaces 1 Aa', rules })).toEqual(['no-special']);
    expect(checkNewPassword({ password: 'Under_score1Aa', rules })).toEqual([]);
  });

  it('lists every rule not met, in a fixed order', () => {
    expect(
      checkNewPassword({
        password: 'abc',
        rules: strict,
        reuse: { sameAsCurrent: true, inHistory: true },
      }),
    ).toEqual([
      'too-short',
      'no-upper',
      'no-digit',
      'no-special',
      'same-as-current',
      'recently-used',
    ]);
  });

  it('says each rule in words, with the length taken from the rules', () => {
    expect(passwordIssueMessage('too-short', strict)).toContain('12');
    expect(passwordIssueMessage('recently-used', strict)).toMatch(/recently/);
  });

  it('keeps the temporary password for 24 hours by default', () => {
    expect(PASSWORD_POLICY.temporaryPasswordTtlMs).toBe(24 * 60 * 60 * 1000);
  });
});
