import { z } from 'zod';

/**
 * The request header that carries the browser tab's branch. The api reads it
 * case-insensitively. A branch outside the user's scope is refused with `AUTH-006`.
 */
export const BRANCH_HEADER = 'X-Loomtiq-Branch';

const named = z.object({ id: z.string(), code: z.string(), name: z.string() });

/**
 * `GET /auth/context` (inside `{ data }`): what the home page shows about the working context.
 * `branch` is null only for a user whose scope reaches no branch today. `company` is null then too,
 * because a company is read from the branch. `financialYear` is the year that holds today's business
 * date at the branch, or null when the company has no such year.
 */
export const workingContextSchema = z.object({
  company: named.nullable(),
  division: named.nullable(),
  branch: named.nullable(),
  financialYear: z
    .object({
      id: z.string(),
      label: z.string(),
      startsOn: z.string(),
      endsOn: z.string(),
      state: z.enum(['open', 'closed']),
    })
    .nullable(),
  employee: z.object({ code: z.string(), name: z.string() }),
  /** The sign-in before this one, as an instant. Null on a first sign-in. */
  lastSignInAt: z.string().nullable(),
  /** The active branch's business date, `YYYY-MM-DD`. Null when `branch` is null. Optional so the contract can merge before the server fills it (ACC-FA01). */
  businessDate: z.iso.date().nullable().optional(),
});

export type WorkingContext = z.infer<typeof workingContextSchema>;
