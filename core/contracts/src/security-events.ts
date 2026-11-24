import { z } from 'zod';

/** The ten audit events, in the order the requirements list them. */
export const securityActivities = [
  'login',
  'logout',
  'password-change',
  'branch-change',
  'year-change',
  'session-termination',
  'access-change',
  'exit-restriction',
  'activity',
  'failed-login',
] as const;

export type SecurityActivity = (typeof securityActivities)[number];

export const securityEventPageSizes = [25, 50, 100] as const;

export const securityEventDefaultPageSize = 50;

/** The longest range one request may read. */
export const securityEventMaxRangeDays = 92;

const DAY_MS = 24 * 60 * 60 * 1000;

function blankToUndefined(value: unknown): unknown {
  return value === undefined || value === '' ? undefined : value;
}

const instant = (name: string) =>
  z.preprocess(
    blankToUndefined,
    z.iso.datetime({ message: `${name} must be an instant, like 2026-01-31T00:00:00Z.` }),
  );

/**
 * `from` and `to` are both inclusive. A missing value, a malformed instant, `from` after `to`, a range
 * over 92 days and a page size other than 25, 50 or 100 are each a WRITE-001 on the field named.
 */
export const securityEventQuerySchema = z
  .object({
    from: instant('from'),
    to: instant('to'),
    employeeCode: z.preprocess(
      blankToUndefined,
      z.string().trim().min(1).max(200, 'Employee code must be at most 200 characters.').optional(),
    ),
    activity: z.preprocess(
      blankToUndefined,
      z
        .enum(securityActivities, { message: 'Activity is not one of the ten audit events.' })
        .optional(),
    ),
    page: z.preprocess(
      blankToUndefined,
      z.coerce.number().int().positive('Page must be at least 1.').default(1),
    ),
    pageSize: z.preprocess(
      blankToUndefined,
      z.coerce
        .number()
        .int()
        .refine(
          (value): value is 25 | 50 | 100 =>
            (securityEventPageSizes as readonly number[]).includes(value),
          'Page size must be 25, 50, or 100.',
        )
        .default(securityEventDefaultPageSize),
    ),
  })
  .superRefine((query, context) => {
    const from = Date.parse(query.from);
    const to = Date.parse(query.to);
    if (from > to) {
      context.addIssue({ code: 'custom', path: ['to'], message: 'To must not be before from.' });
    } else if (to - from > securityEventMaxRangeDays * DAY_MS) {
      context.addIssue({
        code: 'custom',
        path: ['to'],
        message: `The range may be at most ${securityEventMaxRangeDays} days.`,
      });
    }
  });

export type SecurityEventQuery = z.infer<typeof securityEventQuerySchema>;

/** A changed field: its label, and what it was and is, as text to show. Null: there was or is no value. */
export const securityEventChangeSchema = z.object({
  label: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
});

export type SecurityEventChange = z.infer<typeof securityEventChangeSchema>;

export const securityEventSchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  /** Null for a failed login with an unknown code, and for a role change, which names no person. */
  employeeCode: z.string().nullable(),
  employeeName: z.string().nullable(),
  activity: z.enum(securityActivities),
  detail: z.string(),
  /** One entry per changed field, labelled and in the user's language. Empty when nothing is shown. */
  changes: z.array(securityEventChangeSchema),
  client: z.object({ ip: z.string().nullable(), userAgent: z.string().nullable() }).nullable(),
});

export type SecurityEventData = z.infer<typeof securityEventSchema>;

export const securityEventPageSchema = z.object({
  rows: z.array(securityEventSchema),
  total: z.number().int().nonnegative(),
});

export type SecurityEventPageData = z.infer<typeof securityEventPageSchema>;
