import { z } from 'zod';
import { productionOrderPackingUseSchema, quantitySchema } from '@loomtiq/contracts';

/** What an order brought in and used, worked out once when it is completed and kept with that event. */
export const completionFiguresSchema = z.object({
  outputs: z.array(
    z.object({
      outputNumber: z.number().int().min(1),
      reported: quantitySchema,
      /** In percent. Null when the expected quantity rounds to zero. */
      yield: quantitySchema.nullable(),
    }),
  ),
  /** Holds the loss. Null when nothing was packed. */
  packingUse: productionOrderPackingUseSchema.nullable(),
});

export type CompletionFigures = z.infer<typeof completionFiguresSchema>;
