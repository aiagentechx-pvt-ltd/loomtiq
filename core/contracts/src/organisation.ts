import { z } from 'zod';
import { unitPathStepSchema } from './org-unit';

/** Lengths are provisional. */
export const organisationLimits = {
  code: 40,
  name: 200,
} as const;

/** Field message for a code or name that is already used in the installation. */
export const organisationAlreadyExists = 'Already exists';

const code = z
  .string()
  .trim()
  .min(1, 'Code is required.')
  .max(organisationLimits.code, `Code must be at most ${organisationLimits.code} characters.`)
  .regex(/^[A-Za-z0-9-]+$/, 'Code uses letters, digits, and hyphens.');

const name = z
  .string()
  .trim()
  .min(1, 'Name is required.')
  .max(organisationLimits.name, `Name must be at most ${organisationLimits.name} characters.`);

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

/** First save. The server sets the tenant, the actor, and version 1. */
export const createOrganisationSchema = z.object({
  code,
  name,
});

export type CreateOrganisationInput = z.infer<typeof createOrganisationSchema>;

/** Later save. Code is immutable and is not accepted. */
export const updateOrganisationSchema = z.object({
  name,
  version,
});

export type UpdateOrganisationInput = z.infer<typeof updateOrganisationSchema>;

/** Record returned in `{ data }` and in a conflict `server` body. */
export const organisationSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  version: z.number().int().positive(),
  createdAt: z.string(),
  createdBy: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string(),
});

export type OrganisationData = z.infer<typeof organisationSchema>;

export const organisationLabelSchema = z.object({
  name: z.string().nullable(),
});

export type OrganisationLabel = z.infer<typeof organisationLabelSchema>;

/**
 * One entry of `GET /master-data/organisation/branch-labels`: a branch in the caller's scope,
 * inactive ones included.
 */
export const branchLabelSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  companyId: z.string(),
  companyName: z.string(),
  /** Active today. Optional until the API fills it. */
  active: z.boolean().optional(),
  /**
   * The units above the branch today, company first, hidden default units left out. The Users
   * screen groups branches by it. Optional until the API fills it.
   */
  path: z.array(unitPathStepSchema).optional(),
});

export type BranchLabel = z.infer<typeof branchLabelSchema>;
