import { z } from 'zod';
import { count } from './purchasing-refs';
import { comparedSchema, measureMessages } from './report-period';

export const qualityMeasurePaths = { measures: '/v1/quality/measures' } as const;

export const firstPassSchema = z
  .object({
    /** Incoming lots released whole at their first decision. A partial release has not passed. */
    passed: count,
    /** Incoming lots decided for the first time. */
    decided: count,
  })
  .refine(({ passed, decided }) => passed <= decided, {
    message: measureMessages.partAboveWhole,
    path: ['passed'],
  });

/** Decisions of the active branch, dated by the business date they were made on. */
export const qualityMeasuresSchema = z.object({ firstPass: comparedSchema(firstPassSchema) });

export type QualityMeasures = z.infer<typeof qualityMeasuresSchema>;
