import { stockSnapshotFieldsSchema } from '@loomtiq/contracts';
import { z } from 'zod';
import { FILE_NAME_LENGTH_MAX } from '../infra/reconciliation-schema';

/** A year typed wrong, such as 0026. The database cannot keep the year 0 at all. */
const EARLIEST_TAKEN_AT = '2000-01-01T00:00:00Z';

/** What a preview and an import both need beside the file, so that a preview misses nothing. */
export const stockSnapshotRequestSchema = z.object({
  connectionId: z.uuid(),
  fileName: z.string().trim().min(1).max(FILE_NAME_LENGTH_MAX),
  takenAt: stockSnapshotFieldsSchema.shape.takenAt.refine(
    // Zod also runs this on a text that is no time at all. That text has its own problem
    // already, and an invalid date compares false both ways, so `>=` would add a second one.
    (takenAt) => !(new Date(takenAt) < new Date(EARLIEST_TAKEN_AT)),
    'The time the stock was read is before the year 2000.',
  ),
});
