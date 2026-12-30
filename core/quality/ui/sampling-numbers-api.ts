import type { StandardSamplingNumbers } from '@loomtiq/contracts';

/** The numbers of a standard's sampling plan: the pack's, and those the tenant set. */
export interface SamplingNumbersApi {
  /** Only a standard with a plan has numbers. A failed read throws. */
  read(standardCode: string): Promise<StandardSamplingNumbers>;
}
