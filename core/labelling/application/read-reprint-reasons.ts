import { reprintReasonSchema, type ReprintReason } from '@loomtiq/contracts';
import { z } from 'zod';
import type { ReprintReasonLabels, ReprintReasons } from './ports';

/** The words of a reprint reason, or its code when the host gave none or the pack no longer lists it. */
export function reprintReasonLabel(code: string, labels: ReprintReasonLabels | undefined): string {
  return labels?.get(code) ?? code;
}

/** The pack's reasons for a reprint, as the screen's list shows them, with their English words. */
export function readReprintReasons(
  reasons: ReprintReasons,
  labels?: ReprintReasonLabels,
): ReprintReason[] {
  return z.array(reprintReasonSchema).parse(
    reasons().map((reason) => ({
      ...reason,
      label: reprintReasonLabel(reason.code, labels),
    })),
  );
}
