import { placeZoneListSchema, type PlaceZoneList } from '@loomtiq/contracts';
import type { InventoryReadPorts } from './read-deps';

/** The zones the edition's pack lists, with their words; an edition with none gives an empty list. */
export function readPlaceZones(ports: InventoryReadPorts): PlaceZoneList {
  const zones = ports.placeZones?.().zones ?? [];
  const labels = ports.placeZoneLabels?.() ?? {};
  return placeZoneListSchema.parse({
    zones: zones.map((zone) => ({
      key: zone.key,
      label: labels[zone.key] ?? zone.key,
      statuses: zone.statuses,
    })),
  });
}
