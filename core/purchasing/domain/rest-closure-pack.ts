import { z } from 'zod';
import { packReasonsSchema, type WordedReason } from './pack-reasons';

/** The pack topic `rest-closure`: why a clerk may close what is still expected. */
export const restClosurePackSchema = z.object({ reasons: packReasonsSchema });

export type RestClosurePack = z.infer<typeof restClosurePackSchema>;

/** The pack's reasons with the words resolved by the host. */
export type RestClosureReasons = readonly WordedReason[];
