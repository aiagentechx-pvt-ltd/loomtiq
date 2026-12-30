import { samplingNumbersPaths, standardSamplingNumbersSchema } from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';
import type { SamplingNumbersApi } from './sampling-numbers-api';

const failureMessage = 'The sampling numbers could not be loaded.';

/** Browser client for the sampling numbers routes. The shell proxies `/v1` to the api. */
export function httpSamplingNumbersApi(fetchImpl: typeof fetch = fetch): SamplingNumbersApi {
  const http = createScreenHttp(fetchImpl);
  return {
    read: (standardCode) =>
      http.read(withPathId(samplingNumbersPaths.numbers, '{standardCode}', standardCode), {
        schema: standardSamplingNumbersSchema,
        failureMessage,
      }),
  };
}
