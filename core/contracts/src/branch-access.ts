import { z } from 'zod';

/** The longest "Branch you need", in characters. */
export const branchAccessTextLimit = 100;

/** The longest note for the support desk, in characters. */
export const branchAccessNoteLimit = 500;

/**
 * `POST /auth/branch-access/requests` body. `branchText` is free text, a branch name or code, and is
 * not matched to a branch. Messages are translation-catalogue keys.
 */
export const createBranchAccessRequestSchema = z.object({
  branchText: z
    .string('access.branchAccess.error.branchRequired')
    .trim()
    .min(1, 'access.branchAccess.error.branchRequired')
    .max(branchAccessTextLimit, 'access.branchAccess.error.branchTooLong'),
  note: z
    .string()
    .trim()
    .max(branchAccessNoteLimit, 'access.branchAccess.error.noteTooLong')
    .nullish()
    .transform((value) => (value ? value : null)),
});

export type CreateBranchAccessRequestInput = z.infer<typeof createBranchAccessRequestSchema>;

const branchRef = z.object({ id: z.uuid(), code: z.string(), name: z.string() });

/** A user's own request for branch access, as `GET /auth/branch-access` returns it. */
export const branchAccessRequestSchema = z.object({
  id: z.uuid(),
  branchText: z.string(),
  note: z.string().nullable(),
  status: z.enum(['waiting', 'declined', 'approved']),
  /** Instants, ISO 8601 UTC. */
  sentAt: z.iso.datetime(),
  answeredAt: z.iso.datetime().nullable(),
  deskNote: z.string().nullable(),
  /** The branch the support desk assigned. Set when approved. */
  branch: branchRef
    .extend({ division: z.object({ id: z.uuid(), name: z.string() }).nullable() })
    .nullable(),
});

export type BranchAccessRequest = z.infer<typeof branchAccessRequestSchema>;

/**
 * `GET /auth/branch-access` and the answer of `POST /auth/branch-access/requests` (inside
 * `{ data }`): which no-branch screen the signed-in user sees.
 */
export const branchAccessSchema = z.object({
  state: z.enum(['never-assigned', 'withdrawn', 'waiting', 'declined', 'approved']),
  /** The last branch the user worked in. Set only in `withdrawn`. */
  lostBranch: branchRef.nullable(),
  /** The user's newest request. Null in `never-assigned` and `withdrawn`. */
  request: branchAccessRequestSchema.nullable(),
});

export type BranchAccess = z.infer<typeof branchAccessSchema>;
export type BranchAccessState = BranchAccess['state'];
