import type { PlaceZonesPack } from '@loomtiq/inventory';
import { DEFAULT_APPAREL_PACK_ROOT, englishText, readEnglishMessages } from './pack-source';

/** Each zone's name in English by zone key; a zone with no word in the pack stops the start. */
export function loadPlaceZoneLabels(
  zones: PlaceZonesPack,
  packRoot: string = DEFAULT_APPAREL_PACK_ROOT,
): Readonly<Record<string, string>> {
  const messages = readEnglishMessages(packRoot);
  return Object.fromEntries(
    zones.zones.map((zone) => [zone.key, englishText(messages, zone.messageKey, 'place zone')]),
  );
}
