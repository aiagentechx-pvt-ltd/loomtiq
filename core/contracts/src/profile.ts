import { z } from 'zod';

/**
 * `GET /auth/profile` (inside `{ data }`). `employee` is null for a user with
 * no employee record (a system administrator). `branches` are the user's own, ordered by code.
 * `defaultBranchId` is the configured default, not the last branch used.
 * `passwordChangedAt` and `lastSignInAt` are instants; `otherSessions` counts what
 * `POST /auth/sessions/end-others` would end.
 */
export const profileSchema = z.object({
  employee: z
    .object({
      code: z.string(),
      name: z.string(),
      designation: z.string(),
      workEmail: z.string().nullable(),
      status: z.enum(['active', 'inactive']),
    })
    .nullable(),
  roles: z.array(z.object({ id: z.string(), name: z.string() })),
  branches: z.array(z.object({ id: z.string(), code: z.string(), name: z.string() })),
  defaultBranchId: z.string().nullable(),
  passwordChangedAt: z.string().nullable(),
  lastSignInAt: z.string().nullable(),
  otherSessions: z.number().int().nonnegative(),
});

/**
 * `PATCH /auth/default-branch`: the user's own default branch. `null` clears it, so the default rule falls
 * through. Not the administrator's `setDefaultBranchSchema`, which carries a version.
 */
export const setOwnDefaultBranchSchema = z.object({
  branchId: z.uuid('Choose one of your branches.').nullable(),
});

/** `POST /auth/sessions/end-others` (inside `{ data }`): how many sessions ended. `0` is not an error. */
export const endOtherSessionsSchema = z.object({ ended: z.number().int().nonnegative() });

export type Profile = z.infer<typeof profileSchema>;
export type SetOwnDefaultBranchInput = z.infer<typeof setOwnDefaultBranchSchema>;
export type EndOtherSessionsResult = z.infer<typeof endOtherSessionsSchema>;
