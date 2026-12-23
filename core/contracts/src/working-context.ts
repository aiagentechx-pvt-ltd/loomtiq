import { z } from 'zod';

/**
 * The request header that carries the browser tab's branch. The api reads it
 * case-insensitively. A branch outside the user's scope is refused with `AUTH-006`.
 */
export const BRANCH_HEADER = 'X-Loomtiq-Branch';

const named = z.object({ id: z.string(), code: z.string(), name: z.string() });

/**
 * `GET /auth/context` (inside `{ data }`): the working context: what the home page shows, and the time zone the web screens use.
 * `branch` is null only for a user whose scope reaches no branch today. `company` is null then too,
 * because a company is read from the branch.
 */
export const workingContextSchema = z.object({
  company: named.nullable(),
  division: named.nullable(),
  branch: named.nullable(),
  employee: z.object({ code: z.string(), name: z.string() }),
  /** The sign-in before this one, as an instant. Null on a first sign-in. */
  lastSignInAt: z.string().nullable(),
  /** The active branch's business date, `YYYY-MM-DD`. Null when `branch` is null. Optional so the contract can merge before the server fills it (ACC-FA01). */
  businessDate: z.iso.date().nullable().optional(),
  /** The active branch's IANA time zone. Null when the branch has none or `branch` is null. Optional so a client still reads the answer of an older server. */
  timeZone: z.string().nullable().optional(),
});

export type WorkingContext = z.infer<typeof workingContextSchema>;
