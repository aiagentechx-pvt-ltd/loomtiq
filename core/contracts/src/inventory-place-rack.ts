import { z } from 'zod';
import { locationRowSchema } from './inventory-read';

export const placeOccupancies = ['empty', 'in_use'] as const;

const placeRackPlaceSchema = locationRowSchema.pick({ id: true, code: true, name: true }).extend({
  occupancy: z.enum(placeOccupancies),
  /** True while any open count freezes this place, whatever items that count lists (the conservative reading). */
  lockedForCount: z.boolean(),
});

/**
 * The rack a place belongs to, and every place on it, the requested place included (the screen
 * marks it by id). With no rack, `places` is empty. `parentName` is the rack's own parent, null
 * when the rack is a top-level location.
 */
export const placeRackSchema = z.object({
  rack: locationRowSchema
    .pick({ id: true, code: true, name: true, path: true })
    .extend({ parentName: z.string().nullable() })
    .nullable(),
  places: z.array(placeRackPlaceSchema),
});

export type PlaceOccupancy = (typeof placeOccupancies)[number];
export type PlaceRack = z.infer<typeof placeRackSchema>;
