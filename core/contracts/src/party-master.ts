import { z } from 'zod';

export const masterPartyLimits = { codeLength: 40, nameLength: 200, lookupIdsMax: 200 } as const;
/** Supplier first. Customer and subcontractor come later. */
export const masterPartyRoles = ['supplier'] as const;

export const masterPartyMessages = {
  codeRequired: 'Code is required.',
  codeShape: 'Code uses letters, digits, dots, underscores and hyphens.',
  nameRequired: 'Name is required.',
  codeTaken: 'Another party already has this code.',
  notFound: 'The party was not found.',
} as const;

const code = z
  .string()
  .min(1, masterPartyMessages.codeRequired)
  .max(masterPartyLimits.codeLength)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, masterPartyMessages.codeShape);
const name = z
  .string()
  .max(masterPartyLimits.nameLength)
  .refine((value) => value.trim().length > 0, masterPartyMessages.nameRequired);

export const createMasterPartySchema = z.object({
  code,
  name,
  role: z.enum(masterPartyRoles).default('supplier'),
});

export const masterPartySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  role: z.enum(masterPartyRoles),
  active: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  createdBy: z.uuid(),
  updatedAt: z.iso.datetime(),
  updatedBy: z.uuid(),
});

export type CreateMasterPartyInput = z.infer<typeof createMasterPartySchema>;
export type MasterPartyData = z.infer<typeof masterPartySchema>;
