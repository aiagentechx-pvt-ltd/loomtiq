import { z } from 'zod';
import { legalCompanySchema, type LegalCompany } from './legal-company';

/**
 * Lengths are provisional.
 * Code and name are stored exactly as typed. Uniqueness of the code is
 * case-insensitive in the database (`lower(code)`). The name is not unique.
 */
export const companyLimits = {
  code: 40,
  name: 200,
} as const;

/** Field message when the code already exists, ignoring case. */
export const companyAlreadyExists = 'Already exists';

export function companyDeactivateBlocked(name: string): string {
  return `${name} has active branches or warehouses. Deactivate is blocked until they are inactive.`;
}

export function companyWhereUsedBranch(code: string, name: string): string {
  return `Branch ${code} · ${name}`;
}

const code = z
  .string()
  .min(1, 'Code is required.')
  .max(companyLimits.code, `Code must be at most ${companyLimits.code} characters.`)
  .regex(/^[A-Za-z0-9-]+$/, 'Code uses letters, digits, and hyphens.');

const name = z
  .string()
  .min(1, 'Name is required.')
  .max(companyLimits.name, `Name must be at most ${companyLimits.name} characters.`)
  .refine((value) => value.trim().length > 0, 'Name is required.');

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

const legalFields = {
  registeredName: legalCompanySchema.shape.registeredName,
  registrationNo: legalCompanySchema.shape.registrationNo,
  taxNo: legalCompanySchema.shape.taxNo,
  registeredAddress: legalCompanySchema.shape.registeredAddress,
};

/** First save. The server sets the tenant, the actor, and version 1. */
export const createCompanySchema = z.object({
  code,
  name,
  ...legalFields,
});

export type CreateCompanyInput = z.infer<typeof createCompanySchema>;

/** Later save. Code is immutable and is not accepted. */
export const updateCompanySchema = z.object({
  name,
  ...legalFields,
  version,
});

export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;

export const setCompanyActiveSchema = z.object({
  active: z.boolean(),
  version,
});

export type SetCompanyActiveInput = z.infer<typeof setCompanyActiveSchema>;

const pageSize = z.union([
  z.literal(25),
  z.literal(50),
  z.literal(100),
  z.literal('25'),
  z.literal('50'),
  z.literal('100'),
]);

export const companyListQuerySchema = z.object({
  status: z.enum(['active', 'inactive']).optional().default('active'),
  search: z.string().max(200).optional().default(''),
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: pageSize
    .optional()
    .default(25)
    .transform((value) => Number(value) as 25 | 50 | 100),
  sortField: z
    .enum(['code', 'name', 'registeredName', 'activeBranches', 'activeWarehouses'])
    .optional()
    .default('code'),
  sortDirection: z.enum(['asc', 'desc']).optional().default('asc'),
});

export type CompanyListQuery = z.infer<typeof companyListQuerySchema>;

export const companySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  registeredName: z.string(),
  registrationNo: z.string(),
  taxNo: z.string(),
  registeredAddress: z.string(),
  legalCompany: legalCompanySchema.nullable(),
  activeBranchCount: z.number().int().nonnegative(),
  activeWarehouseCount: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  createdBy: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string(),
});

export type CompanyData = z.infer<typeof companySchema>;

export const companyListSchema = z.object({
  rows: z.array(companySchema),
  total: z.number().int().nonnegative(),
  activeCount: z.number().int().nonnegative(),
  inactiveCount: z.number().int().nonnegative(),
});

export type CompanyListData = z.infer<typeof companyListSchema>;

export const companyWhereUsedItemSchema = z.object({
  key: z.string(),
  kind: z.literal('branch'),
  code: z.string(),
  name: z.string(),
});

export const companyWhereUsedSchema = z.object({
  items: z.array(companyWhereUsedItemSchema),
  blocked: z.boolean(),
});

export type CompanyWhereUsedItem = z.infer<typeof companyWhereUsedItemSchema>;
export type CompanyWhereUsedData = z.infer<typeof companyWhereUsedSchema>;

/** Export and customs stay null on a company. The shared legal-company value still validates. */
export function companyLegalCompany(input: {
  registeredName: string;
  registrationNo: string;
  taxNo: string;
  registeredAddress: string;
}): LegalCompany {
  return legalCompanySchema.parse({
    registeredName: input.registeredName,
    registrationNo: input.registrationNo,
    taxNo: input.taxNo,
    registeredAddress: input.registeredAddress,
    exportCode: null,
    customsCode: null,
  });
}
