import { changePasswordSchema, passwordRulesSchema } from '../src';

describe('password contracts', () => {
  it('accepts the rules a policy resolves to', () => {
    expect(
      passwordRulesSchema.parse({
        minLength: 8,
        upper: false,
        lower: false,
        digit: false,
        special: false,
        historyCount: 0,
      }),
    ).toBeTruthy();
  });

  it('rejects rules with a missing or non-integer value', () => {
    expect(passwordRulesSchema.safeParse({ minLength: 8.5 }).success).toBe(false);
  });

  it('needs both passwords, and leaves the rules to the policy', () => {
    expect(changePasswordSchema.safeParse({ currentPassword: 'a', newPassword: 'b' }).success).toBe(
      true,
    );
    expect(changePasswordSchema.safeParse({ currentPassword: '', newPassword: 'b' }).success).toBe(
      false,
    );
    expect(changePasswordSchema.safeParse({ currentPassword: 'a' }).success).toBe(false);
  });
});
