import {
  standardLimitsPaths,
  standardLimitsSchema,
  standardPackLimitsListSchema,
  type StandardLimits,
  type StandardPackLimits,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';

/** The limits in force for the standards of the pack. A failed read throws. */
export interface StandardLimitsReads {
  /** The standards that have limits a tenant may set; the host knows which scoring methods do. */
  standards(): Promise<readonly StandardPackLimits[]>;
  read(standardCode: string): Promise<StandardLimits>;
}

const failureMessage = 'The limits of the standards could not be loaded.';

/** Browser client for the reads of the limits routes. The shell proxies `/v1` to the api. */
export function httpStandardLimitsReads(fetchImpl: typeof fetch = fetch): StandardLimitsReads {
  const http = createScreenHttp(fetchImpl);
  return {
    standards: () =>
      http.read(standardLimitsPaths.list, { schema: standardPackLimitsListSchema, failureMessage }),
    read: (standardCode) =>
      http.read(withPathId(standardLimitsPaths.limits, '{standardCode}', standardCode), {
        schema: standardLimitsSchema,
        failureMessage,
      }),
  };
}

/** Serves these limits from memory, for tests and stories. */
export function memoryStandardLimitsReads(limits: readonly StandardLimits[]): StandardLimitsReads {
  return {
    standards: () => Promise.resolve(limits),
    read: (standardCode) => {
      const found = limits.find((entry) => entry.standardCode === standardCode);
      return found === undefined
        ? Promise.reject(new Error(`No standard with limits has the code ${standardCode}.`))
        : Promise.resolve(found);
    },
  };
}
