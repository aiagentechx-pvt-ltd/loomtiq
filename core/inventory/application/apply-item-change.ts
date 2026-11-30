import type { AppDatabase } from '@loomtiq/db';
import type { ItemChange } from '@loomtiq/contracts';
import { upsertItemCopies, upsertItemVariantCopies } from '../infra/item-copy-repository';

export interface ApplyItemChangeInput {
  tx: AppDatabase;
  tenantId: string;
  change: ItemChange;
}

/** Keeps inventory's copies current inside master-data's write transaction. */
export async function applyItemChange(input: ApplyItemChangeInput): Promise<void> {
  await upsertItemCopies(input.tx, input.tenantId, [input.change.item]);
  if (input.change.variant) {
    await upsertItemVariantCopies(input.tx, input.tenantId, [input.change.variant]);
  }
}
