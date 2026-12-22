import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

/** The inspector's two-letter names for the zones across the width; a zone that has none is shown by its own label. */
const zoneInitialKeys = new Map<string, MessageKey>([
  ['left_edge', 'inspection.capture.zone.left_edge'],
  ['left', 'inspection.capture.zone.left'],
  ['middle', 'inspection.capture.zone.middle'],
  ['right', 'inspection.capture.zone.right'],
  ['right_edge', 'inspection.capture.zone.right_edge'],
]);

/** Gives the short name of a zone: LT, LD, MD, RD or RT. */
export function useZoneInitials(): (zone: { code: string; label: string }) => string {
  const t = useMessages();
  return (zone) => {
    const key = zoneInitialKeys.get(zone.code);
    return key === undefined ? zone.label : t(key);
  };
}
