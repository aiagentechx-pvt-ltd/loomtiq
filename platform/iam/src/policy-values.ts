import { PASSWORD_POLICY } from './password-policy.js';

/** The application clients a policy can target. An application is also a session channel. */
export const POLICY_APPLICATIONS = [
  { id: 'web', name: 'Web app' },
  { id: 'mobile', name: 'Mobile app' },
] as const;

export type PolicyApplication = (typeof POLICY_APPLICATIONS)[number]['id'];

export function isPolicyApplication(value: unknown): value is PolicyApplication {
  return POLICY_APPLICATIONS.some((application) => application.id === value);
}

/** The effective sign-in and session policy of one customer and application. */
export interface PolicyValues {
  /** Idle time before a session locks or ends. */
  idleMinutes: number;
  /** A session in any state ends after this long. */
  absoluteHours: number;
  /** How long before the idle limit the warning shows. */
  warnSeconds: number;
  singleSessionPerChannel: boolean;
  /** Offers "Keep me logged in". */
  keepSignedInAllowed: boolean;
  /** Lets the sign-in page remember the employee code and name. */
  rememberEmployeeAllowed: boolean;
  password: {
    minLength: number;
    upper: boolean;
    lower: boolean;
    digit: boolean;
    special: boolean;
    historyCount: number;
    temporaryHours: number;
  };
  throttle: { attempts: number; windowMinutes: number };
  mfa: { requiredForPrivileged: boolean };
  /** Digits in a floor PIN. */
  pin: { length: number };
  floor: {
    /** Shows the people who signed in recently on a shared screen. */
    recentShown: boolean;
    recentCount: number;
    /** Offers sign-in with the employee code and a PIN. */
    codePinAllowed: boolean;
    /** Floor sign-ins one client address may start in 10 seconds. */
    signInsPerAddress: number;
  };
  badge: { lifetimeDays: number };
}

interface IntegerField {
  readonly kind: 'integer';
  readonly default: number;
  readonly min: number;
  readonly max: number;
}

interface BooleanField {
  readonly kind: 'boolean';
  readonly default: boolean;
}

type FieldDefinition = (IntegerField | BooleanField) & {
  /** The application levels that read this value. The customer level reads every value. */
  readonly applications: readonly PolicyApplication[];
};

const HOUR_MS = 60 * 60 * 1000;

/**
 * Every policy value, its global default and its allowed range, in one place. The dotted name is
 * the key everywhere else: in storage, in the API, and in the audit trail.
 *
 * `minLength` and `temporaryHours` come from `PASSWORD_POLICY`, so the two cannot drift. The other
 * defaults keep the current behaviour (no character rules, no history, no MFA) until the checks
 * that read them are built. Single session and "Keep me logged in" follow the plan.
 */
export const POLICY_FIELDS = {
  idleMinutes: { kind: 'integer', default: 5, min: 1, max: 480, applications: [] },
  absoluteHours: { kind: 'integer', default: 12, min: 1, max: 24, applications: [] },
  warnSeconds: { kind: 'integer', default: 60, min: 15, max: 300, applications: [] },
  singleSessionPerChannel: { kind: 'boolean', default: true, applications: [] },
  keepSignedInAllowed: { kind: 'boolean', default: true, applications: [] },
  rememberEmployeeAllowed: { kind: 'boolean', default: true, applications: [] },
  'password.minLength': {
    kind: 'integer',
    default: PASSWORD_POLICY.minLength,
    min: 8,
    max: 64,
    applications: [],
  },
  'password.upper': { kind: 'boolean', default: false, applications: [] },
  'password.lower': { kind: 'boolean', default: false, applications: [] },
  'password.digit': { kind: 'boolean', default: false, applications: [] },
  'password.special': { kind: 'boolean', default: false, applications: [] },
  'password.historyCount': { kind: 'integer', default: 0, min: 0, max: 24, applications: [] },
  'password.temporaryHours': {
    kind: 'integer',
    default: PASSWORD_POLICY.temporaryPasswordTtlMs / HOUR_MS,
    min: 1,
    max: 168,
    applications: ['mobile'],
  },
  'throttle.attempts': { kind: 'integer', default: 5, min: 1, max: 20, applications: [] },
  'throttle.windowMinutes': { kind: 'integer', default: 15, min: 1, max: 1440, applications: [] },
  'mfa.requiredForPrivileged': { kind: 'boolean', default: false, applications: [] },
  'pin.length': { kind: 'integer', default: 4, min: 4, max: 6, applications: ['mobile'] },
  'floor.recentShown': { kind: 'boolean', default: true, applications: ['mobile'] },
  'floor.recentCount': { kind: 'integer', default: 3, min: 1, max: 6, applications: ['mobile'] },
  'floor.codePinAllowed': { kind: 'boolean', default: true, applications: ['mobile'] },
  'floor.signInsPerAddress': {
    kind: 'integer',
    default: 30,
    min: 3,
    max: 100,
    applications: ['mobile'],
  },
  'badge.lifetimeDays': {
    kind: 'integer',
    default: 365,
    min: 1,
    max: 3650,
    applications: ['mobile'],
  },
} as const satisfies Record<string, FieldDefinition>;

export type PolicyField = keyof typeof POLICY_FIELDS;

export const POLICY_FIELD_NAMES = Object.keys(POLICY_FIELDS) as PolicyField[];

export type PolicyValue = number | boolean;

export type PolicySource = 'application' | 'customer' | 'default';

/** The values one level sets. A field that is missing here is not overridden. */
export type PolicyOverrides = Partial<Record<PolicyField, PolicyValue>>;

/** A change to one level: a value sets the override, `null` removes it. */
export type PolicyPatch = Partial<Record<PolicyField, PolicyValue | null>>;

export type ResolvedPolicy = Record<PolicyField, { value: PolicyValue; source: PolicySource }>;

export interface PolicyIssue {
  field: string;
  message: string;
}

export function isPolicyField(name: string): name is PolicyField {
  return Object.hasOwn(POLICY_FIELDS, name);
}

/** Whether a check reads the value at this level. The customer level (`null`) reads every value. */
export function isReadAt(field: PolicyField, application: PolicyApplication | null): boolean {
  const definition: FieldDefinition = POLICY_FIELDS[field];
  return application === null || definition.applications.includes(application);
}

export function rangeMessage(field: PolicyField): string {
  const definition: FieldDefinition = POLICY_FIELDS[field];
  return definition.kind === 'integer'
    ? `Enter a whole number from ${definition.min} to ${definition.max}.`
    : 'Choose yes or no.';
}

export function isAllowedValue(field: PolicyField, value: unknown): value is PolicyValue {
  const definition: FieldDefinition = POLICY_FIELDS[field];
  if (definition.kind === 'boolean') {
    return typeof value === 'boolean';
  }
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= definition.min &&
    value <= definition.max
  );
}

/** One issue per field that is unknown or out of range. `null` is always allowed: it removes the override. */
export function checkPolicyPatch(patch: Record<string, unknown>): PolicyIssue[] {
  const issues: PolicyIssue[] = [];
  for (const [field, value] of Object.entries(patch)) {
    if (!isPolicyField(field)) {
      issues.push({ field, message: 'This is not a policy value.' });
    } else if (value !== null && !isAllowedValue(field, value)) {
      issues.push({ field, message: rangeMessage(field) });
    }
  }
  return issues;
}

/** The overrides after a patch: a value replaces, `null` removes, and what the patch leaves out stays. */
export function applyPolicyPatch(
  overrides: PolicyOverrides,
  patch: Readonly<Record<string, PolicyValue | null | undefined>>,
): PolicyOverrides {
  const next = new Map<string, PolicyValue>(Object.entries(overrides) as [string, PolicyValue][]);
  for (const [field, value] of Object.entries(patch)) {
    if (value === null) {
      next.delete(field);
    } else if (value !== undefined) {
      next.set(field, value);
    }
  }
  return Object.fromEntries(next);
}

/**
 * The effective value of every field and where it came from: the application level first, then the
 * customer level, then the global default. Stored values that are no longer valid are ignored.
 */
export function layerPolicy(
  customer: PolicyOverrides,
  application: PolicyOverrides | null,
): ResolvedPolicy {
  const resolved: Partial<ResolvedPolicy> = {};
  for (const field of POLICY_FIELD_NAMES) {
    const fromApplication = application?.[field];
    const fromCustomer = customer[field];
    if (fromApplication !== undefined && isAllowedValue(field, fromApplication)) {
      resolved[field] = { value: fromApplication, source: 'application' };
    } else if (fromCustomer !== undefined && isAllowedValue(field, fromCustomer)) {
      resolved[field] = { value: fromCustomer, source: 'customer' };
    } else {
      resolved[field] = { value: POLICY_FIELDS[field].default, source: 'default' };
    }
  }
  return resolved as ResolvedPolicy;
}

/** The typed, nested values a sign-in or session check reads. */
export function policyValuesOf(resolved: ResolvedPolicy): PolicyValues {
  const number = (field: PolicyField): number => Number(resolved[field].value);
  const flag = (field: PolicyField): boolean => resolved[field].value === true;
  return {
    idleMinutes: number('idleMinutes'),
    absoluteHours: number('absoluteHours'),
    warnSeconds: number('warnSeconds'),
    singleSessionPerChannel: flag('singleSessionPerChannel'),
    keepSignedInAllowed: flag('keepSignedInAllowed'),
    rememberEmployeeAllowed: flag('rememberEmployeeAllowed'),
    password: {
      minLength: number('password.minLength'),
      upper: flag('password.upper'),
      lower: flag('password.lower'),
      digit: flag('password.digit'),
      special: flag('password.special'),
      historyCount: number('password.historyCount'),
      temporaryHours: number('password.temporaryHours'),
    },
    throttle: {
      attempts: number('throttle.attempts'),
      windowMinutes: number('throttle.windowMinutes'),
    },
    mfa: { requiredForPrivileged: flag('mfa.requiredForPrivileged') },
    pin: { length: number('pin.length') },
    floor: {
      recentShown: flag('floor.recentShown'),
      recentCount: number('floor.recentCount'),
      codePinAllowed: flag('floor.codePinAllowed'),
      signInsPerAddress: number('floor.signInsPerAddress'),
    },
    badge: { lifetimeDays: number('badge.lifetimeDays') },
  };
}
