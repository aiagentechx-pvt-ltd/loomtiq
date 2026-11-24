import { z } from 'zod';

export const DEFAULT_PLAN_CODE = 'default';

export const PLAN_STATES = ['active', 'suspended', 'expired'] as const;
export type PlanState = (typeof PLAN_STATES)[number];

const KEY = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const BUSINESS_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written as `YYYY-MM-DD`. */
export function isBusinessDate(value: string): boolean {
  if (!BUSINESS_DATE.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const key = z.string().regex(KEY, 'Use lowercase words joined by hyphens.');
const date = z.string().refine(isBusinessDate, 'Use a date as YYYY-MM-DD.');

export const entitlementFields = {
  product: key,
  planCode: z.string().trim().min(1).max(100),
  features: z.array(key).max(200),
  limits: z.record(key, z.number().int().min(0).max(1_000_000_000)),
  validFrom: date,
  validTo: date.nullable(),
  state: z.enum(PLAN_STATES),
};

/** The end date cannot come before the start date. */
export function refineDates<T extends z.ZodType<{ validFrom: string; validTo: string | null }>>(
  schema: T,
) {
  return schema.refine((plan) => plan.validTo === null || plan.validTo >= plan.validFrom, {
    path: ['validTo'],
    message: 'The end date cannot be before the start date.',
  });
}

/** What an operator submits to set a tenant's plan. Features and resource kinds are opaque keys. */
export const entitlementInputSchema = refineDates(z.object(entitlementFields).strict());

export type EntitlementInput = z.infer<typeof entitlementInputSchema>;

/** A tenant's plan as the rules read it. `allFeatures` is true only for the default plan. */
export interface Plan {
  readonly planCode: string;
  readonly allFeatures: boolean;
  readonly features: readonly string[];
  readonly limits: Readonly<Record<string, number>>;
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly state: PlanState;
}

/** A tenant with no plan applied: every feature, no limits, no start date. */
export const DEFAULT_PLAN: Plan = {
  planCode: DEFAULT_PLAN_CODE,
  allFeatures: true,
  features: [],
  limits: {},
  validFrom: null,
  validTo: null,
  state: 'active',
};

export function planHasFeature(plan: Plan, feature: string): boolean {
  return plan.allFeatures || plan.features.includes(feature);
}

/**
 * Why a plan takes no new units, or null when it does (E1). "Today" is an explicit
 * `YYYY-MM-DD` the caller supplies, so the rule never derives a business date from an instant.
 */
export function inactiveReason(plan: Plan, today: string): 'suspended' | 'expired' | null {
  if (plan.state === 'suspended') {
    return 'suspended';
  }
  if (plan.state === 'expired' || (plan.validTo !== null && today > plan.validTo)) {
    return 'expired';
  }
  return null;
}

/** The limit for a kind, or null when the kind is unlimited. */
export function limitFor(plan: Plan, kind: string): number | null {
  const limit = plan.limits[kind];
  return limit === undefined ? null : limit;
}

/** Refuses anything but a `YYYY-MM-DD` date. The caller supplies today's business date (rule 4). */
export function assertToday(today: string): void {
  if (!isBusinessDate(today)) {
    throw new Error(`today must be a business date as YYYY-MM-DD, not ${JSON.stringify(today)}.`);
  }
}
