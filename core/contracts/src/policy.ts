import { z } from 'zod';

/**
 * The application clients a policy or a sign-in notice can target (`GET /access/applications`).
 * An application is also a session channel. IAM holds the same set; a test in the api keeps
 * the two equal.
 */
export const applications = [
  { id: 'web', name: 'Web app' },
  { id: 'mobile', name: 'Mobile app' },
] as const;

export const applicationIdSchema = z.enum(['web', 'mobile']);

export type ApplicationId = z.infer<typeof applicationIdSchema>;

export const applicationDataSchema = z.object({
  id: applicationIdSchema,
  name: z.string(),
});

export const applicationListSchema = z.array(applicationDataSchema);

export type ApplicationData = z.infer<typeof applicationDataSchema>;

/** The whole-number range of each integer policy value. IAM holds the same ranges. */
export const policyRanges = {
  idleMinutes: { min: 1, max: 480 },
  absoluteHours: { min: 1, max: 24 },
  warnSeconds: { min: 15, max: 300 },
  'password.minLength': { min: 8, max: 64 },
  'password.historyCount': { min: 0, max: 24 },
  'password.temporaryHours': { min: 1, max: 168 },
  'throttle.attempts': { min: 1, max: 20 },
  'throttle.windowMinutes': { min: 1, max: 1440 },
  'pin.length': { min: 4, max: 6 },
  'floor.recentCount': { min: 1, max: 6 },
  'floor.signInsPerAddress': { min: 3, max: 100 },
  'badge.lifetimeDays': { min: 1, max: 3650 },
} as const;

/**
 * The application levels that read each value. The customer level reads every value, so it is not
 * listed. IAM holds the same lists; a test in the api keeps the two equal.
 */
export const policyFieldApplications = {
  idleMinutes: [],
  absoluteHours: [],
  warnSeconds: [],
  singleSessionPerChannel: [],
  keepSignedInAllowed: [],
  rememberEmployeeAllowed: [],
  'password.minLength': [],
  'password.upper': [],
  'password.lower': [],
  'password.digit': [],
  'password.special': [],
  'password.historyCount': [],
  'password.temporaryHours': ['mobile'],
  'throttle.attempts': [],
  'throttle.windowMinutes': [],
  'mfa.requiredForPrivileged': [],
  'pin.length': ['mobile'],
  'floor.recentShown': ['mobile'],
  'floor.recentCount': ['mobile'],
  'floor.codePinAllowed': ['mobile'],
  'floor.signInsPerAddress': ['mobile'],
  'badge.lifetimeDays': ['mobile'],
} as const satisfies Record<string, readonly ApplicationId[]>;

type RangedField = keyof typeof policyRanges;

/** One issue, and so one `fields` entry, however a number misses its range. `null` removes the override. */
function ranged(field: RangedField) {
  const { min, max } = policyRanges[field];
  return z
    .number('Enter a whole number.')
    .superRefine((value, context) => {
      if (!Number.isInteger(value) || value < min || value > max) {
        context.addIssue({
          code: 'custom',
          message: `Enter a whole number from ${min} to ${max}.`,
        });
      }
    })
    .nullable()
    .optional();
}

const flag = z.boolean('Choose yes or no.').nullable().optional();

/**
 * The values to change at one level. A value sets the override, `null` removes it, and a value left
 * out stays as it is. Nested as in the contract; the view flattens the names with dots.
 */
export const policyValuesPatchSchema = z
  .object({
    idleMinutes: ranged('idleMinutes'),
    absoluteHours: ranged('absoluteHours'),
    warnSeconds: ranged('warnSeconds'),
    singleSessionPerChannel: flag,
    keepSignedInAllowed: flag,
    rememberEmployeeAllowed: flag,
    password: z
      .object({
        minLength: ranged('password.minLength'),
        upper: flag,
        lower: flag,
        digit: flag,
        special: flag,
        historyCount: ranged('password.historyCount'),
        temporaryHours: ranged('password.temporaryHours'),
      })
      .strict()
      .optional(),
    throttle: z
      .object({
        attempts: ranged('throttle.attempts'),
        windowMinutes: ranged('throttle.windowMinutes'),
      })
      .strict()
      .optional(),
    mfa: z.object({ requiredForPrivileged: flag }).strict().optional(),
    pin: z
      .object({ length: ranged('pin.length') })
      .strict()
      .optional(),
    floor: z
      .object({
        recentShown: flag,
        recentCount: ranged('floor.recentCount'),
        codePinAllowed: flag,
        signInsPerAddress: ranged('floor.signInsPerAddress'),
      })
      .strict()
      .optional(),
    badge: z
      .object({ lifetimeDays: ranged('badge.lifetimeDays') })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((values, context) => {
    if (Object.keys(flattenPolicyPatch(values)).length === 0) {
      context.addIssue({ code: 'custom', message: 'Change at least one value.' });
    }
  });

export type PolicyValuesPatch = z.infer<typeof policyValuesPatchSchema>;

/** `PATCH /access/policy`. `application` is `null` for the customer level. */
export const updatePolicySchema = z.object({
  application: applicationIdSchema.nullable(),
  values: policyValuesPatchSchema,
  /** The version of the level as read: 0 for a level that has never been saved. */
  version: z.number().int().min(0),
});

export type UpdatePolicyInput = z.infer<typeof updatePolicySchema>;

/** `GET /access/policy?application=`. Leave `application` out for the customer level. */
export const policyQuerySchema = z.object({
  application: applicationIdSchema.optional(),
});

export type PolicyQuery = z.infer<typeof policyQuerySchema>;

export const policySourceSchema = z.enum(['application', 'customer', 'default']);

export type PolicySource = z.infer<typeof policySourceSchema>;

/**
 * The policy at one level. Every value is listed under its dotted name (`password.minLength`) with
 * the level it comes from, so the screen can show an inherited value and offer to override it.
 */
export const policyViewSchema = z.object({
  /** The level being viewed. `null` is the customer. */
  application: applicationIdSchema.nullable(),
  /** The version of the override row at this level: 0 until the level is first saved. */
  version: z.number().int().min(0),
  values: z.record(
    z.string(),
    z.object({
      value: z.union([z.number(), z.boolean()]),
      source: policySourceSchema,
    }),
  ),
});

export type PolicyView = z.infer<typeof policyViewSchema>;

/** The patch as `{ 'password.minLength': 12, idleMinutes: null }`: one entry per value to set or remove. */
export function flattenPolicyPatch(values: unknown): Record<string, number | boolean | null> {
  const flat: Record<string, number | boolean | null> = {};
  if (typeof values !== 'object' || values === null) {
    return flat;
  }
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) {
      continue;
    }
    if (typeof value === 'object' && value !== null) {
      for (const [inner, leaf] of Object.entries(value)) {
        if (leaf !== undefined) {
          flat[`${key}.${inner}`] = leaf as number | boolean | null;
        }
      }
    } else {
      flat[key] = value as number | boolean | null;
    }
  }
  return flat;
}
