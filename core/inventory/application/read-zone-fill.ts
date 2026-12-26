import { zoneFillSchema, type ZoneFill } from '@loomtiq/contracts';
import { fillByZone } from '../domain/zone-fill';
import { readZonedPlaces } from './place-fill';
import { readInScope, type InventoryReadPorts, type InventoryReader } from './read-deps';

/** How full the branch's storage places are, by zone, in the order and the words of the pack. */
export function readZoneFill(
  reader: InventoryReader,
  ports: Pick<InventoryReadPorts, 'placeZones' | 'placeZoneLabels'>,
  branchId: string,
): Promise<ZoneFill> {
  const zoneKeys = ports.placeZones?.().zones.map(({ key }) => key) ?? [];
  const labels = ports.placeZoneLabels?.() ?? {};
  return readInScope(reader, async (tx) => {
    const zones = fillByZone(zoneKeys, await readZonedPlaces(tx, branchId));
    return zoneFillSchema.parse({
      zones: zones.map(({ zoneKey, ...fill }) => ({
        zone: zoneKey === null ? null : { key: zoneKey, label: labels[zoneKey] ?? zoneKey },
        ...fill,
      })),
    });
  });
}
