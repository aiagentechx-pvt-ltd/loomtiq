import { z } from 'zod';
import { commandEnvelope, commandId } from './inventory-commands';
import { moneySchema } from './money';
import { version } from './purchasing-read';
import { id } from './purchasing-refs';
import { freeMinutes } from './purchasing-waiting';

export const saveSupplierWaitingTermsSchema = z.object({
  ...commandEnvelope,
  supplierId: id,
  /** Null for new terms, the version read for a change. */
  expectedVersion: version.nullable(),
  freeMinutes,
  ratePerHour: moneySchema,
});

export const supplierWaitingTermsResultSchema = z.object({
  commandId,
  supplierId: id,
  version,
});

export type SaveSupplierWaitingTermsInput = z.infer<typeof saveSupplierWaitingTermsSchema>;
export type SupplierWaitingTermsResult = z.infer<typeof supplierWaitingTermsResultSchema>;
