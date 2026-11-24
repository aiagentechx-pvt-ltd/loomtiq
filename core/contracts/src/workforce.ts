import { z } from 'zod';

/** Every status an employee can hold. Only an administrator changes it, or the exit policy. */
export const employeeStatuses = ['active', 'inactive'] as const;
export type EmployeeStatus = (typeof employeeStatuses)[number];

/**
 * When an employee becomes inactive without an administrator. `manual` is the
 * default: separation and settlement are context only. The requirements rule is
 * `on_separation_approved`.
 */
export const exitPolicies = ['manual', 'on_separation_approved', 'on_fnf_settled'] as const;
export type ExitPolicy = (typeof exitPolicies)[number];

export const separationReasons = [
  'resigned',
  'terminated',
  'retired',
  'absconded',
  'other',
] as const;
export type SeparationReason = (typeof separationReasons)[number];

export const separationStates = ['draft', 'approved'] as const;
export type SeparationState = (typeof separationStates)[number];

export const fnfStatuses = ['not_applicable', 'pending', 'settled'] as const;
export type FnfStatus = (typeof fnfStatuses)[number];

export const accessRequestStates = ['open', 'fulfilled', 'cancelled'] as const;
export type AccessRequestState = (typeof accessRequestStates)[number];

/** What caused a status change. Policy triggers name the policy that fired. */
export const statusChangeTriggers = [
  'admin',
  'policy_on_separation_approved',
  'policy_on_fnf_settled',
  'external',
] as const;
export type StatusChangeTrigger = (typeof statusChangeTriggers)[number];

/** The built-in source. Another source is the customer's own HRMS. */
export const ownEmploymentSource = 'loomtiq';

/** Lengths are provisional. */
export const employeeLimits = {
  code: 40,
  fullName: 200,
  designation: 200,
  email: 254,
  mobile: 20,
  reason: 500,
  remarks: 1000,
  reference: 100,
  note: 1000,
} as const;

export const employeeAlreadyExists = 'Already exists';
export const employeeCompanyRequired = 'Company is required.';
export const employeeBranchRequired = 'Home branch is required.';
export const employeeBranchOutsideCompany = 'The home branch does not belong to this company.';
export const employeeCompanyInactive = 'The company is inactive.';
export const employeeBranchInactive = 'The home branch is inactive.';

const plainDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Enter a date.');

const uuid = (message: string) =>
  z
    .string()
    .min(1, message)
    .refine((value) => z.uuid().safeParse(value).success, message);

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

const blankToNull = (value: unknown) =>
  typeof value === 'string' && value.trim().length === 0 ? null : value;

const text = (label: string, max: number) =>
  z
    .string()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be at most ${max} characters.`)
    .refine((value) => value.trim().length > 0, `${label} is required.`);

const code = z
  .string()
  .min(1, 'Employee code is required.')
  .max(employeeLimits.code, `Employee code must be at most ${employeeLimits.code} characters.`)
  .regex(/^[A-Za-z0-9-]+$/, 'Employee code uses letters, digits, and hyphens.');

const workEmail = z.preprocess(
  blankToNull,
  z
    .string()
    .max(employeeLimits.email, `Work email must be at most ${employeeLimits.email} characters.`)
    .pipe(z.email('Enter a valid work email.'))
    .nullable(),
);

const mobile = z.preprocess(
  blankToNull,
  z
    .string()
    .max(employeeLimits.mobile, `Mobile must be at most ${employeeLimits.mobile} characters.`)
    .regex(/^[0-9+() -]{6,}$/, 'Enter a valid mobile number.')
    .nullable(),
);

const bodyFields = {
  fullName: text('Full name', employeeLimits.fullName),
  designation: text('Designation', employeeLimits.designation),
  dateOfJoining: plainDate,
  workEmail,
  mobile,
  homeBranchId: uuid(employeeBranchRequired),
};

/**
 * The field rules the screens use, shared with the external-event schema so an
 * event is held to the same rules as a form (a real calendar date, a trimmed
 * non-blank name, a code of letters, digits and hyphens).
 */
export const employeeFieldSchemas = {
  code,
  fullName: bodyFields.fullName,
  designation: bodyFields.designation,
  plainDate,
  workEmail,
  mobile,
  reason: text('Reason', employeeLimits.reason),
} as const;

const companyField = { companyId: uuid(employeeCompanyRequired) };

/**
 * Fields executeWrite accepts. `companyId` is a command argument: the pipeline
 * strips it from the body, as it does for a branch's company.
 */
export const createEmployeeBodySchema = z.object({ code, ...bodyFields });
export type CreateEmployeeBody = z.infer<typeof createEmployeeBodySchema>;

/** Form and HTTP body. The code is chosen once and never changes. */
export const createEmployeeSchema = z.object({ code, ...companyField, ...bodyFields });
export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const updateEmployeeBodySchema = z.object({ ...bodyFields, version });
export type UpdateEmployeeBody = z.infer<typeof updateEmployeeBodySchema>;

export const updateEmployeeSchema = z.object({ ...companyField, ...bodyFields, version });
export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

/** Make inactive or make active. The reason is mandatory. */
export const setEmployeeStatusSchema = z.object({
  status: z.enum(employeeStatuses),
  reason: text('Reason', employeeLimits.reason),
  effectiveOn: plainDate,
  version,
});
export type SetEmployeeStatusInput = z.infer<typeof setEmployeeStatusSchema>;

const separationFields = {
  lastWorkingDay: plainDate,
  reason: z.enum(separationReasons, { error: 'Choose a reason.' }),
  remarks: z.preprocess(
    (value) => (value === undefined ? '' : value),
    z
      .string()
      .max(employeeLimits.remarks, `Remarks must be at most ${employeeLimits.remarks} characters.`),
  ),
  /** `false` records that no full-and-final settlement applies. */
  fnfApplicable: z.boolean(),
};

export const recordSeparationSchema = z.object(separationFields);
export type RecordSeparationInput = z.infer<typeof recordSeparationSchema>;

export const updateSeparationSchema = z.object({ ...separationFields, version });
export type UpdateSeparationInput = z.infer<typeof updateSeparationSchema>;

export const approveSeparationSchema = z.object({ version });
export type ApproveSeparationInput = z.infer<typeof approveSeparationSchema>;

export const settleFnfSchema = z.object({
  settledOn: plainDate,
  reference: text('Reference', employeeLimits.reference),
  version,
  /** Names a superseded separation after a rehire. Omitted, the current one is settled. */
  separationId: z.uuid().optional(),
});
export type SettleFnfInput = z.infer<typeof settleFnfSchema>;

export const requestAccessSchema = z.object({
  note: text('Note', employeeLimits.note),
});
export type RequestAccessInput = z.infer<typeof requestAccessSchema>;

export const cancelAccessRequestSchema = z.object({ version });
export type CancelAccessRequestInput = z.infer<typeof cancelAccessRequestSchema>;

export const separationSchema = z.object({
  id: z.uuid(),
  lastWorkingDay: z.string(),
  reason: z.enum(separationReasons),
  remarks: z.string(),
  state: z.enum(separationStates),
  approvedBy: z.string().nullable(),
  approvedAt: z.string().nullable(),
  fnfStatus: z.enum(fnfStatuses),
  fnfSettledOn: z.string().nullable(),
  fnfReference: z.string().nullable(),
  version: z.number().int().positive(),
});
export type SeparationData = z.infer<typeof separationSchema>;

export const employeeAccessRequestSchema = z.object({
  id: z.uuid(),
  state: z.enum(accessRequestStates),
  requestedBy: z.string(),
  requestedAt: z.string(),
  note: z.string(),
  version: z.number().int().positive(),
});
export type AccessRequestData = z.infer<typeof employeeAccessRequestSchema>;

export const employeeSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  fullName: z.string(),
  designation: z.string(),
  dateOfJoining: z.string(),
  workEmail: z.string().nullable(),
  mobile: z.string().nullable(),
  companyId: z.uuid(),
  homeBranchId: z.uuid(),
  status: z.enum(employeeStatuses),
  statusReason: z.string().nullable(),
  statusEffectiveOn: z.string().nullable(),
  source: z.string(),
  externalRef: z.string().nullable(),
  separation: separationSchema.nullable(),
  /** The open request, or the latest one when none is open. */
  accessRequest: employeeAccessRequestSchema.nullable(),
  /** The exit policy now in force, so a screen can explain it. */
  exitPolicy: z.enum(exitPolicies),
  version: z.number().int().positive(),
  createdAt: z.string(),
  createdBy: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string(),
});
export type EmployeeData = z.infer<typeof employeeSchema>;

const pageSize = z.union([
  z.literal(25),
  z.literal(50),
  z.literal(100),
  z.literal('25'),
  z.literal('50'),
  z.literal('100'),
]);

export const employeeSortFields = ['code', 'fullName', 'designation'] as const;

export const employeeListQuerySchema = z.object({
  status: z.enum(employeeStatuses).optional().default('active'),
  search: z.string().max(200).optional().default(''),
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: pageSize
    .optional()
    .default(25)
    .transform((value) => Number(value) as 25 | 50 | 100),
  sortField: z.enum(employeeSortFields).optional().default('code'),
  sortDirection: z.enum(['asc', 'desc']).optional().default('asc'),
  fnfStatus: z.enum(fnfStatuses).optional(),
  accessRequested: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  companyId: z.uuid().optional(),
  homeBranchId: z.uuid().optional(),
});
export type EmployeeListQuery = z.infer<typeof employeeListQuerySchema>;

export const employeeListSchema = z.object({
  rows: z.array(employeeSchema),
  total: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  inactiveCount: z.number().int().nonnegative(),
});
export type EmployeeListData = z.infer<typeof employeeListSchema>;

export const employeeOptionsSchema = z.object({
  companies: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string() })),
  branches: z.array(
    z.object({ id: z.uuid(), code: z.string(), name: z.string(), companyId: z.uuid() }),
  ),
});
export type EmployeeOptions = z.infer<typeof employeeOptionsSchema>;
