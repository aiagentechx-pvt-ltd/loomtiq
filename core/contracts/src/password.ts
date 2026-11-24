import { z } from 'zod';

/**
 * `GET /auth/password-rules` (inside `{ data }`): the password rules in force for the signed-in
 * user's customer, for the "Your new password needs" checklist. `minLength` is a whole number of
 * characters, each character rule says whether a class of character is required, and
 * `historyCount` is how many of the user's last passwords cannot be used again (0: none).
 */
export const passwordRulesSchema = z.object({
  minLength: z.number().int().min(1),
  upper: z.boolean(),
  lower: z.boolean(),
  digit: z.boolean(),
  special: z.boolean(),
  historyCount: z.number().int().min(0),
});

export type PasswordRules = z.infer<typeof passwordRulesSchema>;

/**
 * `POST /auth/change-password` body. The length and character rules are not checked here: the
 * policy decides them, and a failure lists every rule not met (`WRITE-001`).
 */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.').max(1024),
  newPassword: z.string().max(1024),
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
