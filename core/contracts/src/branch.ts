import { z } from 'zod';
import { legalCompanySchema, type LegalCompany } from './legal-company';
import { ianaTimeZoneSchema } from './time-zone';

/**
 * Lengths are provisional.
 * Code and name are stored exactly as typed. Code uniqueness is
 * case-insensitive in the database (`lower(code)`). The name is not unique.
 */
export const branchLimits = {
  code: 40,
  name: 200,
  address: 1000,
} as const;

/** Field message when the code already exists, ignoring case. */
export const branchAlreadyExists = 'Already exists';

export const branchCompanyRequired = 'Company is required.';

export const branchSelectCompany = 'Select a company';

export const branchCoordinatePair = 'Enter both latitude and longitude, or leave both empty.';

export const branchLatitudeRange = 'Latitude must be between -90 and 90.';

export const branchLongitudeRange = 'Longitude must be between -180 and 180.';

/** Same sentence as `branch.move.sameCompany`. */
export const branchMoveSameCompany = 'Choose a different company.';

const code = z
  .string()
  .min(1, 'Code is required.')
  .max(branchLimits.code, `Code must be at most ${branchLimits.code} characters.`)
  .regex(/^[A-Za-z0-9-]+$/, 'Code uses letters, digits, and hyphens.');

const name = z
  .string()
  .min(1, 'Name is required.')
  .max(branchLimits.name, `Name must be at most ${branchLimits.name} characters.`)
  .refine((value) => value.trim().length > 0, 'Name is required.');

const address = z
  .string()
  .min(1, 'Address is required.')
  .max(branchLimits.address, `Address must be at most ${branchLimits.address} characters.`)
  .refine((value) => value.trim().length > 0, 'Address is required.');

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

const companyId = z
  .string()
  .min(1, branchCompanyRequired)
  .refine((value) => z.uuid().safeParse(value).success, branchCompanyRequired);

const latitude = z.number().min(-90, branchLatitudeRange).max(90, branchLatitudeRange).nullable();

const longitude = z
  .number()
  .min(-180, branchLongitudeRange)
  .max(180, branchLongitudeRange)
  .nullable();

const timeZone = z
  .string()
  .refine((value) => value.trim().length > 0, 'Time zone is required.')
  .pipe(ianaTimeZoneSchema);

const legalFields = {
  registeredName: legalCompanySchema.shape.registeredName,
  registrationNo: legalCompanySchema.shape.registrationNo,
  taxNo: legalCompanySchema.shape.taxNo,
  registeredAddress: legalCompanySchema.shape.registeredAddress,
  exportCode: legalCompanySchema.shape.exportCode,
  customsCode: legalCompanySchema.shape.customsCode,
};

const siteFields = {
  name,
  address,
  latitude,
  longitude,
  timeZone,
  ...legalFields,
};

function withCoordinates<T extends z.ZodType>(schema: T) {
  return schema.superRefine((value, ctx) => {
    const site = value as { latitude: number | null; longitude: number | null };
    const latitudeMissing = site.latitude === null;
    const longitudeMissing = site.longitude === null;
    if (latitudeMissing === longitudeMissing) {
      return;
    }
    ctx.addIssue({
      code: 'custom',
      path: [latitudeMissing ? 'latitude' : 'longitude'],
      message: branchCoordinatePair,
    });
  });
}

/**
 * Fields executeWrite accepts. `companyId` is a command argument: the pipeline
 * strips it from the body.
 */
export const createBranchBodySchema = withCoordinates(z.object({ code, ...siteFields }));

export type CreateBranchBody = z.infer<typeof createBranchBodySchema>;

/** Form and HTTP body. The route reads `companyId` before executeWrite. */
export const createBranchSchema = withCoordinates(z.object({ code, companyId, ...siteFields }));

export type CreateBranchInput = z.infer<typeof createBranchSchema>;

/** Later save. Code and company are immutable here. Move is the only company change. */
export const updateBranchSchema = withCoordinates(z.object({ ...siteFields, version }));

export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

export const setBranchActiveSchema = z.object({
  active: z.boolean(),
  version,
});

export type SetBranchActiveInput = z.infer<typeof setBranchActiveSchema>;

const pageSize = z.union([
  z.literal(25),
  z.literal(50),
  z.literal(100),
  z.literal('25'),
  z.literal('50'),
  z.literal('100'),
]);

export const branchListQuerySchema = z.object({
  status: z.enum(['active', 'inactive']).optional().default('active'),
  search: z.string().max(200).optional().default(''),
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: pageSize
    .optional()
    .default(25)
    .transform((value) => Number(value) as 25 | 50 | 100),
  sortField: z
    .enum(['code', 'name', 'company', 'timeZone', 'registeredName'])
    .optional()
    .default('code'),
  sortDirection: z.enum(['asc', 'desc']).optional().default('asc'),
  companyId: z.uuid().optional(),
});

export type BranchListQuery = z.infer<typeof branchListQuerySchema>;

export const branchSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  companyId: z.uuid(),
  companyCode: z.string(),
  companyName: z.string(),
  address: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  timeZone: z.string().nullable(),
  registeredName: z.string(),
  registrationNo: z.string(),
  taxNo: z.string(),
  registeredAddress: z.string(),
  exportCode: z.string().nullable(),
  customsCode: z.string().nullable(),
  legalCompany: legalCompanySchema.nullable(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  createdBy: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string(),
});

export type BranchData = z.infer<typeof branchSchema>;

export const branchListSchema = z.object({
  rows: z.array(branchSchema),
  total: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  inactiveCount: z.number().int().nonnegative(),
});

export type BranchListData = z.infer<typeof branchListSchema>;

export const branchCompanyOptionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
});

export type BranchCompanyOption = z.infer<typeof branchCompanyOptionSchema>;

export const branchCompanyOptionsSchema = z.object({
  rows: z.array(branchCompanyOptionSchema),
});

export type BranchCompanyOptions = z.infer<typeof branchCompanyOptionsSchema>;

/** Legal-company value for a branch. Export and customs stay null when omitted. */
export function branchLegalCompany(input: {
  registeredName: string;
  registrationNo: string;
  taxNo: string;
  registeredAddress: string;
  exportCode?: string | null;
  customsCode?: string | null;
}): LegalCompany {
  return legalCompanySchema.parse({
    registeredName: input.registeredName,
    registrationNo: input.registrationNo,
    taxNo: input.taxNo,
    registeredAddress: input.registeredAddress,
    exportCode: input.exportCode ?? null,
    customsCode: input.customsCode ?? null,
  });
}
