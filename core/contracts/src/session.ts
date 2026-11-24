import { z } from 'zod';

/** The states of a server-side session. A session in any state is `expired` after its absolute lifetime. */
export const sessionStates = ['active', 'locked', 'expired'] as const;

export const sessionStateSchema = z.enum(sessionStates);

export type SessionState = z.infer<typeof sessionStateSchema>;

/**
 * `GET /auth/session` (inside `{ data }`).
 *
 * - `idleLimitSeconds` is the idle time after which the session locks, or ends without "Keep me
 *   logged in" (policy `idleMinutes`).
 * - `warnAtSeconds` is the idle time, counted from the last activity, at which the screen shows the
 *   warning: `idleLimitSeconds` less the policy's `warnSeconds`, never below 0.
 * - `absoluteExpiresAt` is the instant the session ends in any state (policy `absoluteHours`).
 */
export const sessionViewSchema = z.object({
  state: sessionStateSchema,
  idleLimitSeconds: z.number().int().min(1),
  warnAtSeconds: z.number().int().min(0),
  absoluteExpiresAt: z.iso.datetime(),
  keepSignedIn: z.boolean(),
});

export type SessionView = z.infer<typeof sessionViewSchema>;

/** `POST /auth/session/unlock` body. The password is checked by IAM, never here. */
export const unlockSessionSchema = z.object({
  password: z.string().min(1, 'Enter your password.').max(1024),
});

export type UnlockSessionInput = z.infer<typeof unlockSessionSchema>;
