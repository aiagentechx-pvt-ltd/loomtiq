import type {
  ClearSamplingNumbersInput,
  SetSamplingNumbersInput,
  StandardSamplingNumbers,
  TenantSamplingNumbers,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type SamplingNumbersOutcome =
  { ok: true; result: TenantSamplingNumbers } | { ok: false; failure: WriteFailureBody };

/** The numbers of a standard's sampling plan: the pack's, and those the tenant sets. */
export interface SamplingNumbersApi {
  /** Only a standard with a plan has numbers. A failed read throws. */
  read(standardCode: string): Promise<StandardSamplingNumbers>;
  save(standardCode: string, command: SetSamplingNumbersInput): Promise<SamplingNumbersOutcome>;
  /** The pack's numbers stand again from the day the tenant's end. */
  clear(standardCode: string, command: ClearSamplingNumbersInput): Promise<SamplingNumbersOutcome>;
}
