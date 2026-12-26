import { inventoryCommandLimits } from '@loomtiq/contracts';
import { z } from 'zod';
import { addRepeatedCodeIssues } from './repeated-codes';

export const packCodeSchema = z
  .string()
  .regex(new RegExp(`^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`));

export const packMessageKeySchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/, 'Message key is dotted words.');

const severityClassSchema = z.object({
  code: packCodeSchema,
  labelKey: packMessageKeySchema,
  hintKey: packMessageKeySchema.optional(),
});

const zoneSchema = z.object({ code: packCodeSchema, labelKey: packMessageKeySchema });

const unitRemovalReasonSchema = z.object({ code: packCodeSchema, labelKey: packMessageKeySchema });

const defectSchema = z.object({
  code: packCodeSchema,
  labelKey: packMessageKeySchema,
  severityClasses: z
    .array(packCodeSchema)
    .min(1, 'A defect must list at least one severity class.'),
});

/** The pack topic `defects`: the severity classes, zones, defects and removal reasons an inspector may choose from. */
export const defectsPackSchema = z
  .object({
    severityClasses: z.array(severityClassSchema).min(1, 'List at least one severity class.'),
    zones: z.array(zoneSchema),
    defects: z.array(defectSchema),
    /** Why a unit is taken out of a sample. A pack that lists none allows no removal. */
    unitRemovalReasons: z.array(unitRemovalReasonSchema).default([]),
  })
  .superRefine((pack, ctx) => {
    addRepeatedCodeIssues(
      pack.unitRemovalReasons.map((reason) => reason.code),
      ['unitRemovalReasons'],
      ctx,
    );
    const classCodes = new Set(pack.severityClasses.map((severityClass) => severityClass.code));
    pack.defects.forEach((defect, defectIndex) => {
      defect.severityClasses.forEach((classCode, classIndex) => {
        if (!classCodes.has(classCode)) {
          ctx.addIssue({
            code: 'custom',
            path: ['defects', defectIndex, 'severityClasses', classIndex],
            message: `Defect "${defect.code}" names severity class "${classCode}", which is not listed.`,
          });
        }
      });
    });
  });

export type DefectsPack = z.infer<typeof defectsPackSchema>;
