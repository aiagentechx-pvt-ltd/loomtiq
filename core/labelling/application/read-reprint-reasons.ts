import { reprintReasonSchema, type ReprintReason } from '@loomtiq/contracts';
import { z } from 'zod';
import type { ReprintReasonLabels, ReprintReasons } from './ports';

/** The pack's reasons for a reprint, as the screen's list shows them, with their English words. */
export function readReprintReasons(
  reasons: ReprintReasons,
  labels?: ReprintReasonLabels,
): ReprintReason[] {
  return z.array(reprintReasonSchema).parse(
    reasons().map((reason) => ({
      ...reason,
      label: labels?.get(reason.code) ?? reason.code,
    })),
  );
}
