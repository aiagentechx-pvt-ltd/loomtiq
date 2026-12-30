import type { StandardSamplingNumbers } from '@loomtiq/contracts';
import type { SamplingNumbersApi } from './sampling-numbers-api';

/** Keeps the numbers of one standard in memory, for tests and stories. A save starts now or is planned. */
export class MemorySamplingNumbersApi implements SamplingNumbersApi {
  constructor(private numbers: StandardSamplingNumbers) {}

  read: SamplingNumbersApi['read'] = (standardCode) =>
    standardCode === this.numbers.standardCode
      ? Promise.resolve(this.numbers)
      : Promise.reject(new Error(`No standard with a sampling plan has the code ${standardCode}.`));

  save: SamplingNumbersApi['save'] = (_standardCode, { numbers, validFrom, version }) => {
    const { asOf } = this.numbers;
    const startsOn = validFrom ?? asOf;
    const result = { numbers, validFrom: startsOn, validTo: null, version: (version ?? 0) + 1 };
    this.numbers = { ...this.numbers, [startsOn > asOf ? 'planned' : 'current']: result };
    return Promise.resolve({ ok: true, result });
  };

  clear: SamplingNumbersApi['clear'] = (_standardCode, { endsOn = this.numbers.asOf }) => {
    const ended = this.numbers.planned ?? this.numbers.current;
    if (ended === null) throw new Error('The sample has no numbers to clear.');
    const period = this.numbers.planned === null ? 'current' : 'planned';
    this.numbers = { ...this.numbers, [period]: null };
    return Promise.resolve({ ok: true, result: { ...ended, validTo: endsOn } });
  };
}
