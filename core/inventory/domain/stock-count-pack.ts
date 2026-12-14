import { stockCountLimits } from '@loomtiq/contracts';
import { z } from 'zod';

/** The pack topic `stock-count`: the most lines one count may hold. A pack may lower the ceiling, never raise it. */
export const stockCountPackSchema = z.object({
  maxLines: z.number().int().min(1).max(stockCountLimits.linesCeiling),
});

export type StockCountPack = z.infer<typeof stockCountPackSchema>;
