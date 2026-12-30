import type { StandardSamplingNumbers } from '@loomtiq/contracts';
import type { SamplingNumbersApi } from './sampling-numbers-api';

/** Keeps the numbers of one standard in memory, for tests and stories. */
export class MemorySamplingNumbersApi implements SamplingNumbersApi {
  constructor(private readonly numbers: StandardSamplingNumbers) {}

  read: SamplingNumbersApi['read'] = (standardCode) =>
    standardCode === this.numbers.standardCode
      ? Promise.resolve(this.numbers)
      : Promise.reject(new Error(`No standard with a sampling plan has the code ${standardCode}.`));
}
