import { z } from 'zod';

/**
 * Lengths are provisional.
 * One value is stored on a company and on a branch. Export and customs codes are
 * used by a branch and stay null on a company.
 */
export const legalCompanyLimits = {
  registeredName: 200,
  registrationNo: 80,
  taxNo: 80,
  registeredAddress: 1000,
  exportCode: 80,
  customsCode: 80,
} as const;

function requiredLine(label: string, max: number) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be at most ${max} characters.`);
}

function optionalLine(label: string, max: number) {
  return z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters.`)
    .nullable()
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value.length === 0) {
        return null;
      }
      return value;
    });
}

/** Shared legal-company value for company and branch masters. */
export const legalCompanySchema = z.object({
  registeredName: requiredLine('Registered name', legalCompanyLimits.registeredName),
  registrationNo: requiredLine('Registration no.', legalCompanyLimits.registrationNo),
  taxNo: requiredLine('Tax / VAT no.', legalCompanyLimits.taxNo),
  registeredAddress: requiredLine('Registered address', legalCompanyLimits.registeredAddress),
  exportCode: optionalLine('Export code', legalCompanyLimits.exportCode),
  customsCode: optionalLine('Customs code', legalCompanyLimits.customsCode),
});

export type LegalCompany = z.infer<typeof legalCompanySchema>;

const capturedAt = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, {
  error: 'capturedAt must be a UTC timestamp.',
});

/**
 * Copy of the legal-company value at the moment a document is issued.
 * The document stores this object. A later edit of the master does not change it.
 */
export const legalCompanySnapshotSchema = z.object({
  source: z.enum(['company', 'branch']),
  sourceId: z.uuid('sourceId must be a UUID.'),
  capturedAt,
  legalCompany: legalCompanySchema,
});

export type LegalCompanySnapshot = z.infer<typeof legalCompanySnapshotSchema>;

export function snapshotLegalCompany(input: {
  source: 'company' | 'branch';
  sourceId: string;
  legalCompany: LegalCompany;
  capturedAt?: Date;
}): LegalCompanySnapshot {
  return legalCompanySnapshotSchema.parse({
    source: input.source,
    sourceId: input.sourceId,
    capturedAt: (input.capturedAt ?? new Date()).toISOString(),
    legalCompany: input.legalCompany,
  });
}
