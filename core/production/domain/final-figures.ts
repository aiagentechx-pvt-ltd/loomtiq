import { z } from 'zod';
import { productionOrderOutputSchema, productionOrderPackingUseSchema } from '@loomtiq/contracts';

/**
 * What an order brought in and used: the final record, stored once with the event that closes it.
 * Until then the figures are worked out from its movements, because a completed order still takes a
 * reversal and a return (ADR-0039 D4).
 */
export const finalFiguresSchema = z.object({
  outputs: z.array(
    productionOrderOutputSchema
      .pick({ expected: true, reported: true, yield: true })
      .extend({ outputNumber: z.number().int().min(1) }),
  ),
  /** One entry for each lot that was packed from, with its loss unless the two units could not be compared. */
  packingUse: z.array(productionOrderPackingUseSchema),
});

export type FinalFigures = z.infer<typeof finalFiguresSchema>;
