import { z } from 'zod';

/**
 * `GET /api/public/sign-in-info` on IAM. Public, so every field here may be
 * read by anyone who can reach the customer's sign-in address.
 *
 * - `when` is the notice's validity as ISO 8601 UTC instants: the start, then `/` and the end when
 *   the notice has one. The page formats it for the reader. `what` is plain text, and the page
 *   escapes it.
 * - `footer.businessDate` is `null` until branch settings exist.
 * - `footer.environment` is `null` in production and a label elsewhere.
 */
export const signInInfoSchema = z.object({
  customerName: z.string(),
  notices: z.array(z.object({ when: z.string(), what: z.string() })),
  footer: z.object({
    company: z.string().nullable(),
    supportContact: z.string().nullable(),
    businessDate: z.string().nullable(),
    environment: z.string().nullable(),
  }),
});

export type SignInInfo = z.infer<typeof signInInfoSchema>;

/**
 * `GET /auth/branches` (inside `{ data }`): the branches the signed-in user may
 * work in. `isDefault` marks the branch the default rule resolves (last used, then the configured
 * default) and is true for at most one entry. The web app shows the chooser only when there are
 * several branches and none is the default.
 */
export const authorisedBranchSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  /** The visible division above the branch today, or null when there is none. */
  division: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});

export type AuthorisedBranch = z.infer<typeof authorisedBranchSchema>;
