import { holdReasonListSchema, type HoldReasonList } from '@loomtiq/contracts';
import type { InventoryReadPorts } from './read-deps';

/** The hold reasons the edition's pack lists, with their words; an edition with none gives an empty list. */
export function readHoldReasons(ports: InventoryReadPorts): HoldReasonList {
  const reasons = ports.holdReasons?.().reasons ?? [];
  const labels = ports.holdReasonLabels?.() ?? {};
  return holdReasonListSchema.parse({
    reasons: reasons.map((reason) => ({ ...reason, label: labels[reason.code] ?? reason.code })),
  });
}
