import { z } from 'zod';
import { ianaTimeZoneSchema } from './time-zone';
import { legalCompanySchema } from './legal-company';

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

const code = z
  .string()
  .trim()
  .min(1, 'Code is required.')
  .max(40, 'Code must be at most 40 characters.')
  .regex(/^[A-Za-z0-9-]+$/, 'Code uses letters, digits, and hyphens.');

const name = z
  .string()
  .trim()
  .min(1, 'Name is required.')
  .max(200, 'Name must be at most 200 characters.');

const masterFields = {
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  legalCompany: legalCompanySchema.nullable(),
  version: z.number().int().positive(),
  updatedAt: z.string(),
};

/** Company master returned in `{ data }` and in a conflict `server` body. */
export const companyMasterSchema = z.object({
  kind: z.literal('company'),
  ...masterFields,
});

export type CompanyMaster = z.infer<typeof companyMasterSchema>;

/** Branch master returned in `{ data }` and in a conflict `server` body. */
export const branchMasterSchema = z.object({
  kind: z.literal('branch'),
  companyId: z.uuid(),
  timeZone: ianaTimeZoneSchema.nullable(),
  ...masterFields,
});

export type BranchMaster = z.infer<typeof branchMasterSchema>;

export const orgMasterSchema = z.discriminatedUnion('kind', [
  companyMasterSchema,
  branchMasterSchema,
]);

export type OrgMaster = z.infer<typeof orgMasterSchema>;

/** Legal-company edit. Permission keys wait for the company and branch screens. */
export const updateLegalCompanySchema = z.object({
  kind: z.enum(['company', 'branch']),
  id: z.uuid(),
  version,
  legalCompany: legalCompanySchema,
});

export type UpdateLegalCompanyInput = z.infer<typeof updateLegalCompanySchema>;

/**
 * Branch move body. The branch id and the target company are command arguments.
 * `executeWrite` strips organisation ids from the body. The only column written
 * is `org.branch.company_id`.
 */
export const moveBranchSchema = z.object({
  version,
});

export type MoveBranchInput = z.infer<typeof moveBranchSchema>;

/**
 * Branch time-zone body. The branch id is a command argument.
 * `executeWrite` strips organisation ids from the body.
 */
export const setBranchTimeZoneSchema = z.object({
  version,
  timeZone: ianaTimeZoneSchema,
});

export type SetBranchTimeZoneInput = z.infer<typeof setBranchTimeZoneSchema>;

export const orgSettingSchema = z.object({
  id: z.uuid(),
  ownerId: z.uuid(),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  version: z.number().int().positive(),
  updatedAt: z.string(),
});

export type OrgSettingData = z.infer<typeof orgSettingSchema>;

/** Branch-setting create body. The branch id is a command argument. */
export const createBranchSettingSchema = z.object({
  code,
  name,
});

export type CreateBranchSettingInput = z.infer<typeof createBranchSettingSchema>;

export const updateBranchSettingSchema = z.object({
  id: z.uuid(),
  code,
  name,
  version,
});

export type UpdateBranchSettingInput = z.infer<typeof updateBranchSettingSchema>;

/** Company-setting create body. The company id is a command argument. */
export const createCompanySettingSchema = z.object({
  code,
  name,
});

export type CreateCompanySettingInput = z.infer<typeof createCompanySettingSchema>;

export const updateCompanySettingSchema = z.object({
  id: z.uuid(),
  code,
  name,
  version,
});

export type UpdateCompanySettingInput = z.infer<typeof updateCompanySettingSchema>;
