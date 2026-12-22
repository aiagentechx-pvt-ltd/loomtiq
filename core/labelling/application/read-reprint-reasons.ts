import { reprintReasonSchema, type ReprintReason } from '@loomtiq/contracts';
import { z } from 'zod';
import type { ReprintReasons } from './ports';

/** The pack's reasons for a reprint, as the screen's list shows them. */
export function readReprintReasons(reasons: ReprintReasons): ReprintReason[] {
  return z.array(reprintReasonSchema).parse(reasons());
}
