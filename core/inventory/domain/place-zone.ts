import { nearlyFullPercentSchema, stockStatuses } from '@loomtiq/contracts';
import { z } from 'zod';
import { messageKeySchema } from './message-key';
import { stockStateKeySchema } from './stock-state';

const statusSchema = z.enum(stockStatuses, {
  error: (issue) => `Status "${String(issue.input)}" is not a stock status.`,
});

const placeZoneSchema = z.object({
  key: stockStateKeySchema,
  messageKey: messageKeySchema,
  statuses: z.array(statusSchema).min(1, 'Statuses must list at least one status.'),
});

export type PlaceZone = z.infer<typeof placeZoneSchema>;

/** The pack topic `place-zones`: each zone's key, its word key and the statuses it may hold (ADR-0034 D1), and when a place counts as nearly full. */
export const placeZonesPackSchema = z
  .object({
    zones: z.array(placeZoneSchema),
    /** The percent of its capacity from which a place counts as nearly full. Absent: nobody is warned. */
    nearlyFullPercent: nearlyFullPercentSchema.optional(),
  })
  .superRefine((pack, ctx) => {
    const zoneKeys = new Set<string>();
    pack.zones.forEach((zone, index) => {
      if (zoneKeys.has(zone.key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['zones', index, 'key'],
          message: `Zone "${zone.key}" is listed more than once.`,
        });
      }
      zoneKeys.add(zone.key);
    });
  });

export type PlaceZonesPack = z.infer<typeof placeZonesPackSchema>;

/**
 * A handling unit whose tree holds several statuses needs a zone that takes every one of them
 * (ADR-0034 D3). A zone key the pack does not list takes nothing.
 */
export function zoneTakesStatuses(
  zones: readonly PlaceZone[],
  zoneKey: string,
  statuses: readonly string[],
): boolean {
  const zone = zones.find((candidate) => candidate.key === zoneKey);
  if (zone === undefined) {
    return false;
  }
  return statuses.every((status) => zone.statuses.some((taken) => taken === status));
}
