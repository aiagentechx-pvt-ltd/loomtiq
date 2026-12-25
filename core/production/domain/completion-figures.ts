import { z } from 'zod';
import { productionOrderOutputSchema, productionOrderPackingUseSchema } from '@loomtiq/contracts';

/** What an order brought in and used, worked out once when it is completed and kept with that event. */
export const completionFiguresSchema = z.object({
  outputs: z.array(
    productionOrderOutputSchema
      .pick({ reported: true, yield: true })
      .extend({ outputNumber: z.number().int().min(1) }),
  ),
  /** Holds the loss, unless the two units could not be compared. Null when nothing was packed. */
  packingUse: productionOrderPackingUseSchema.nullable(),
});

export type CompletionFigures = z.infer<typeof completionFiguresSchema>;
