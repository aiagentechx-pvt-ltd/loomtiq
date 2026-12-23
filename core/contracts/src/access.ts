import { z } from 'zod';
import { commandId } from './inventory-commands';
import { securityActivities } from './security-events';
import { userKinds } from './user-kinds';

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.'));

const employeeCode = z
  .string()
  .trim()
  .min(1, 'Employee code is required.')
  .max(64, 'Employee code must be at most 64 characters.')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    'Employee code uses letters, digits, dots, hyphens, and underscores.',
  );

/** Contact detail only: the login is the employee code, so an empty email is allowed. */
const optionalEmail = z
  .union([email, z.literal('').transform(() => null), z.null()])
  .optional()
  .transform((value) => value ?? null);

export const identityCheckMethods = ['id-card-seen', 'video-call', 'known-in-person'] as const;

/** The support desk's record of how it checked who is asking, before it issues a password. */
export const identityCheckSchema = z.object({
  checkedBy: z
    .string()
    .trim()
    .min(1, 'Enter who checked.')
    .max(200, 'Checked by must be at most 200 characters.'),
  method: z.enum(identityCheckMethods, 'Choose how identity was checked.'),
  checkedAt: z.iso
    .datetime({ offset: true, error: 'Enter when the check was made.' })
    .refine(
      (value) => Date.parse(value) <= Date.now() + 60_000,
      'The check cannot be in the future.',
    ),
});

export type IdentityCheckInput = z.infer<typeof identityCheckSchema>;

export const userDisplayName = z
  .string()
  .trim()
  .min(1, 'Name is required.')
  .max(200, 'Name must be at most 200 characters.');

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

const roleCode = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Code is required.')
  .max(40, 'Code must be at most 40 characters.')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Code uses lowercase letters, digits, and hyphens.');

const roleName = z
  .string()
  .trim()
  .min(1, 'Name is required.')
  .max(200, 'Name must be at most 200 characters.');

export const userClasses = ['CO', 'RO', 'BR'] as const;
export type UserClass = (typeof userClasses)[number];

const assignmentSchema = z.object({
  level: z.enum(['branch', 'company', 'unit', 'corporate']),
  roleId: z.uuid('Choose a role.'),
  branchId: z.uuid().nullable().optional(),
  companyId: z.uuid().nullable().optional(),
  /** A division, region zone, region or zone. The regional operations user (RO) holds one of these. */
  unitId: z.uuid().nullable().optional(),
});

export type AssignmentInput = z.infer<typeof assignmentSchema>;

function checkAssignments(assignments: readonly AssignmentInput[], ctx: z.RefinementCtx): void {
  const branches = new Set<string>();
  const companies = new Set<string>();
  const units = new Set<string>();
  let corporate = false;
  assignments.forEach((assignment, index) => {
    if (assignment.level === 'branch') {
      if (!assignment.branchId || assignment.companyId || assignment.unitId) {
        ctx.addIssue({
          code: 'custom',
          path: ['assignments', index, 'branchId'],
          message: 'A branch assignment needs a branch and no company.',
        });
        return;
      }
      if (branches.has(assignment.branchId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['assignments', index, 'branchId'],
          message: 'A user has one role per branch.',
        });
        return;
      }
      branches.add(assignment.branchId);
      return;
    }
    if (assignment.level === 'company') {
      if (!assignment.companyId || assignment.branchId || assignment.unitId) {
        ctx.addIssue({
          code: 'custom',
          path: ['assignments', index, 'companyId'],
          message: 'A company assignment needs a company and no branch.',
        });
        return;
      }
      if (companies.has(assignment.companyId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['assignments', index, 'companyId'],
          message: 'A user has one role per company.',
        });
        return;
      }
      companies.add(assignment.companyId);
      return;
    }
    if (assignment.level === 'unit') {
      if (!assignment.unitId || assignment.branchId || assignment.companyId) {
        ctx.addIssue({
          code: 'custom',
          path: ['assignments', index, 'unitId'],
          message: 'A regional assignment needs a unit and no branch or company.',
        });
        return;
      }
      if (units.has(assignment.unitId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['assignments', index, 'unitId'],
          message: 'A user has one role per unit.',
        });
        return;
      }
      units.add(assignment.unitId);
      return;
    }
    if (assignment.branchId || assignment.companyId || assignment.unitId) {
      ctx.addIssue({
        code: 'custom',
        path: ['assignments', index, 'level'],
        message: 'A corporate assignment has no branch, company or unit.',
      });
      return;
    }
    if (corporate) {
      ctx.addIssue({
        code: 'custom',
        path: ['assignments', index, 'level'],
        message: 'A user has one corporate role.',
      });
      return;
    }
    corporate = true;
  });
}

export const createUserSchema = z
  .object({
    employeeCode,
    email: optionalEmail,
    displayName: userDisplayName,
    identityCheck: identityCheckSchema,
    assignments: z.array(assignmentSchema),
  })
  .superRefine((input, ctx) => checkAssignments(input.assignments, ctx));

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    email: optionalEmail,
    displayName: userDisplayName,
    version,
    assignments: z.array(assignmentSchema),
    /** When sent, the assignments must match it, as on fulfil. The person page sends it. */
    userClass: z.enum(userClasses, 'Choose a user class.').optional(),
    /**
     * When sent, saved in the same write as the assignments. It must be a branch the new
     * assignments reach. Left out, the default branch does not change.
     */
    defaultBranchId: z.uuid().nullable().optional(),
  })
  .superRefine((input, ctx) => {
    checkAssignments(input.assignments, ctx);
    if (input.userClass) {
      checkClass({ userClass: input.userClass, assignments: input.assignments }, ctx);
    }
  });

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/** `POST /access/users/:id/reset-password`. */
export const resetPasswordSchema = z.object({
  commandId,
  identityCheck: identityCheckSchema,
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** Shown once to the desk user. It is never stored in a readable form and never read back. */
export const temporaryPasswordIssueSchema = z.object({
  temporaryPassword: z.string(),
  expiresAt: z.string(),
});

export type TemporaryPasswordIssue = z.infer<typeof temporaryPasswordIssueSchema>;

/**
 * `issued` is null when the command id was used before: the password is shown once and never stored,
 * so a repeat makes no second password and cannot show the first one again.
 */
export const resetPasswordResultSchema = z.object({
  issued: temporaryPasswordIssueSchema.nullable(),
});

export const userActiveSchema = z.object({
  version,
});

export type UserActiveInput = z.infer<typeof userActiveSchema>;

export const createRoleSchema = z.object({
  code: roleCode,
  name: roleName,
  permissionKeys: z.array(z.string()),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.object({
  name: roleName,
  version,
  permissionKeys: z.array(z.string()),
});

export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

export const roleActiveSchema = z.object({
  version,
});

export type RoleActiveInput = z.infer<typeof roleActiveSchema>;

const page = z.preprocess(
  (value) => (value === undefined || value === '' ? 1 : value),
  z.coerce.number().int().positive('Page must be at least 1.'),
);

const pageSize = z.preprocess(
  (value) => (value === undefined || value === '' ? 25 : value),
  z.coerce
    .number()
    .int()
    .refine(
      (value) => value === 25 || value === 50 || value === 100,
      'Page size must be 25, 50, or 100.',
    ),
);

const optionalSearch = z.preprocess(
  (value) => (value === undefined || value === '' ? undefined : value),
  z.string().trim().max(200, 'Search must be at most 200 characters.').optional(),
);

const status = z.preprocess(
  (value) => (value === undefined || value === '' ? 'active' : value),
  z.enum(['active', 'inactive']),
);

const sortDirection = z.preprocess(
  (value) => (value === undefined || value === '' ? 'asc' : value),
  z.enum(['asc', 'desc']),
);

/**
 * The tabs of the Users screen. `wrong-passwords` is an attention flag, not a state: IAM has no
 * lockout, so these people are also `active`. The others follow `accessState`.
 */
export const userListViews = [
  'all',
  'active',
  'wrong-passwords',
  'first-sign-in-pending',
  'blocked-workforce-exit',
  'inactive',
] as const;
export type UserListView = (typeof userListViews)[number];

const optionalUuid = z.preprocess(
  (value) => (value === undefined || value === '' ? undefined : value),
  z.uuid().optional(),
);

/** `CO,RO` in a query string, or an array. Empty means every class. */
const classFilter = z.preprocess(
  (value) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((part) => part.trim())
          .filter((part) => part.length > 0)
      : value,
  z.array(z.enum(userClasses)).optional(),
);

export const userListQuerySchema = z.object({
  /** Kept for callers that predate `view`. `view` wins when both are sent. */
  status,
  view: z.preprocess(
    (value) => (value === undefined || value === '' ? undefined : value),
    z.enum(userListViews).optional(),
  ),
  search: optionalSearch,
  userClass: classFilter,
  /** People whose scope reaches this branch today, through any assignment. */
  branchId: optionalUuid,
  /** People who hold this role in any assignment. */
  roleId: optionalUuid,
  page,
  pageSize,
  sortField: z.preprocess(
    (value) => (value === undefined || value === '' ? 'name' : value),
    z.enum(['name', 'employeeCode', 'email', 'updatedAt', 'lastSignInAt']),
  ),
  sortDirection,
});

export type UserListQuery = z.infer<typeof userListQuerySchema>;

export const roleListQuerySchema = z.object({
  status,
  search: optionalSearch,
  page,
  pageSize,
  sortField: z.preprocess(
    (value) => (value === undefined || value === '' ? 'code' : value),
    z.enum(['code', 'name', 'updatedAt']),
  ),
  sortDirection,
});

export type RoleListQuery = z.infer<typeof roleListQuerySchema>;

export const assignmentDataSchema = z.object({
  id: z.string(),
  level: z.enum(['branch', 'company', 'unit', 'corporate']),
  roleId: z.string(),
  roleCode: z.string(),
  roleName: z.string(),
  branchId: z.string().nullable(),
  companyId: z.string().nullable(),
  /** Set on a `unit` assignment (a regional user), else null. */
  unitId: z.string().nullable(),
  unitLevel: z.enum(['division', 'region_zone', 'region', 'zone']).nullable(),
  unitCode: z.string().nullable(),
  unitName: z.string().nullable(),
});

/**
 * Where a user stands, for the Users screen. Workforce exit wins over everything: an employee Workforce has made
 * inactive is blocked whether or not the exit consumer has deactivated the user yet.
 */
export const accessStates = [
  'active',
  'first-sign-in-pending',
  'blocked-workforce-exit',
  'inactive',
] as const;
export type AccessState = (typeof accessStates)[number];

export const userDataSchema = z.object({
  id: z.string(),
  employeeCode: z.string(),
  email: z.string().nullable(),
  displayName: z.string(),
  active: z.boolean(),
  version: z.number().int(),
  updatedAt: z.string(),
  assignments: z.array(assignmentDataSchema),
  /** CO is corporate, RO is regional (unit), BR is branch or company. Read from the assignments. */
  userClass: z.enum(userClasses),
  /** The branch the user starts in. It must be one of the branches in their scope. */
  defaultBranchId: z.string().nullable(),
  accessState: z.enum(accessStates),
  /** Staff, or a supplier user, who has no floor badge or PIN. Missing means staff. */
  userKind: z.enum(userKinds).optional(),
  /** The user's most recent successful sign-in, an instant. Null until they first sign in. */
  lastSignInAt: z.string().nullable(),
  /** The Workforce employee behind the sign-in code. Null when the tenant has no such employee record. */
  employee: z
    .object({
      code: z.string(),
      name: z.string(),
      designation: z.string(),
      status: z.enum(['active', 'inactive']),
      /**
       * The employee's home branch in Workforce. The screen shows its division from the branch path
       * (`branchLabelSchema`). Optional until the API fills it.
       */
      homeBranchId: z.string().nullable().optional(),
    })
    .nullable(),
  /**
   * Failed sign-ins in the last 24 hours, from the security audit log. A rolling window, because
   * the organisation has no single time zone. Optional until the API fills it.
   */
  recentWrongPasswords: z.number().int().nonnegative().optional(),
  /**
   * How many active branches the user's scope reaches today. Null for a corporate user, who
   * reaches every branch. Optional until the API fills it.
   */
  branchCount: z.number().int().nonnegative().nullable().optional(),
});

export type UserData = z.infer<typeof userDataSchema>;

/** People in each tab of the Users screen, for the same search and filters, whatever the tab. */
const count = z.number().int().nonnegative();

export const userListCountsSchema = z.object({
  all: count,
  active: count,
  'wrong-passwords': count,
  'first-sign-in-pending': count,
  'blocked-workforce-exit': count,
  inactive: count,
} satisfies Record<UserListView, z.ZodNumber>);

export type UserListCounts = z.infer<typeof userListCountsSchema>;

/** One live session of a user, for the administrator. Tokens and addresses are never shown. */
export const userSessionSchema = z.object({
  /** An instant: when the session signed in. */
  since: z.string(),
  /** An instant: the last heartbeat, or the sign-in. */
  lastActivityAt: z.string(),
  channel: z.string(),
  /**
   * The browser of the user's newest `login` audit row at or before `since`; null when there is
   * none. A browser session keeps no link to its IAM sign-in event, so this is a best match.
   */
  userAgent: z.string().nullable(),
  locked: z.boolean(),
});

export type UserSessionData = z.infer<typeof userSessionSchema>;

/** `GET /access/users/:id/sign-in`: the Sign-in panel of the person page. */
export const userSignInSchema = z.object({
  /** An instant. Null when IAM has no password history for the login. */
  passwordChangedAt: z.string().nullable(),
  /** As `UserData.recentWrongPasswords`: the last 24 hours. */
  recentWrongPasswords: z.number().int().nonnegative(),
  /** The policy's `throttle.attempts`: from this many, the list flags the person. */
  wrongPasswordLimit: z.number().int().positive(),
  lastSignInAt: z.string().nullable(),
  sessions: z.array(userSessionSchema),
  /** The policy's `singleSessionPerChannel`, for the line under the session. */
  singleSessionPerChannel: z.boolean(),
});

export type UserSignInData = z.infer<typeof userSignInSchema>;

/** `POST /access/users/:id/sign-out-everywhere`: how many sessions and refresh tokens ended. */
export const signOutEverywhereResultSchema = z.object({
  ended: z.number().int().nonnegative(),
});

export type SignOutEverywhereResult = z.infer<typeof signOutEverywhereResultSchema>;

/** One line of the exit page's timeline, already worded in the user's language. */
export const userExitEventSchema = z.object({
  /** An instant. */
  at: z.string(),
  activity: z.enum(securityActivities),
  detail: z.string(),
});

/** `GET /access/users/:id/exit`: why a `blocked-workforce-exit` user was blocked, and what happened around it. */
export const userExitSchema = z.object({
  /**
   * An instant: when the exit consumer blocked access (the "Employee exit restriction" audit row).
   * Null while Workforce has made the employee inactive but the consumer has not run yet.
   */
  blockedAt: z.string().nullable(),
  /** The display name of the Workforce user who approved the Left entry; null when Workforce does not say. */
  approvedBy: z.string().nullable(),
  /** A business date, `YYYY-MM-DD`; null when Workforce does not say. */
  lastWorkingDay: z.iso.date().nullable(),
  /** Sessions ended by the block. Null for exits recorded before the count was kept, and while pending. */
  sessionsEnded: z.number().int().nonnegative().nullable(),
  /**
   * Security events of this person from one day before the block (or before now, while pending)
   * onwards, oldest first, at most 20.
   */
  events: z.array(userExitEventSchema),
});

export type UserExitData = z.infer<typeof userExitSchema>;

export const roleDataSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  version: z.number().int(),
  updatedAt: z.string(),
  permissionKeys: z.array(z.string()),
  /** Active users who hold the role. Only the role list and the single-role read fill it. */
  userCount: z.number().int().nonnegative().optional(),
});

export type RoleData = z.infer<typeof roleDataSchema>;

/** The people a change to a role reaches: the first few by name, and how many hold it in all. */
export const rolePeopleSchema = z.object({
  total: z.number().int().nonnegative(),
  people: z.array(z.object({ id: z.string(), displayName: z.string(), employeeCode: z.string() })),
});

export type RolePeopleData = z.infer<typeof rolePeopleSchema>;

export const accessRequestStatuses = ['open', 'fulfilled', 'cancelled'] as const;

export const accessRequestListQuerySchema = z.object({
  status: z.preprocess(
    (value) => (value === undefined || value === '' ? 'open' : value),
    z.enum(['open', 'fulfilled', 'cancelled', 'all']),
  ),
});

export type AccessRequestListQuery = z.infer<typeof accessRequestListQuerySchema>;

/** One Workforce request for ERP access, with the employee it is for. Read from Workforce, never copied. */
export const accessRequestSchema = z.object({
  id: z.string(),
  status: z.enum(accessRequestStatuses),
  employee: z.object({
    code: z.string(),
    name: z.string(),
    designation: z.string(),
    companyId: z.string(),
    homeBranchId: z.string(),
    status: z.enum(['active', 'inactive']),
  }),
  note: z.string().nullable(),
  /** The display name of who asked. */
  requestedBy: z.string(),
  /** An instant. */
  requestedAt: z.string(),
});

export type AccessRequestItem = z.infer<typeof accessRequestSchema>;

/** The user class must agree with the assignments: CO is corporate, RO is unit, BR is branch or company. */
function checkClass(
  input: { userClass: UserClass; assignments: readonly AssignmentInput[] },
  ctx: z.RefinementCtx,
): void {
  const allowed: Record<UserClass, readonly AssignmentInput['level'][]> = {
    CO: ['corporate'],
    RO: ['unit'],
    BR: ['branch', 'company'],
  };
  const levels = allowed[input.userClass];
  if (
    input.assignments.length === 0 ||
    input.assignments.some((assignment) => !levels.includes(assignment.level))
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['assignments'],
      message: `A ${input.userClass} user needs ${levels.join(' or ')} assignments only.`,
    });
  }
}

export const fulfilAccessRequestSchema = z
  .object({
    userClass: z.enum(userClasses, 'Choose a user class.'),
    assignments: z.array(assignmentSchema),
    defaultBranchId: z.uuid().nullable(),
    email: optionalEmail,
    identityCheck: identityCheckSchema,
  })
  .superRefine((input, ctx) => {
    checkAssignments(input.assignments, ctx);
    checkClass(input, ctx);
  });

export type FulfilAccessRequestInput = z.infer<typeof fulfilAccessRequestSchema>;

/**
 * `issued` is null only when the request was already fulfilled and this call returns the user that
 * the first call made: the temporary password is shown once and is never stored, so it cannot be
 * shown again. Use reset-password for a new one.
 */
export const fulfilAccessRequestResultSchema = z.object({
  data: userDataSchema,
  issued: temporaryPasswordIssueSchema.nullable(),
});

export type FulfilAccessRequestResult = z.infer<typeof fulfilAccessRequestResultSchema>;

export const setDefaultBranchSchema = z.object({
  branchId: z.uuid().nullable(),
  version,
});

export type SetDefaultBranchInput = z.infer<typeof setDefaultBranchSchema>;
