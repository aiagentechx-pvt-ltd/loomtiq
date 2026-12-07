import { invalid } from './errors';
import type { PurchasingCommandOptions } from './options';

/** The business date of the command's branch as the host supplies it; a body never names one. */
export async function commandBusinessDate(options: PurchasingCommandOptions): Promise<string> {
  if (!options.businessDateOf) {
    throw invalid('businessDate', 'The host gave no business date, so this cannot be worked out.');
  }
  return options.businessDateOf(options.branchId);
}
