import {
  samplingNumbersPaths,
  standardSamplingNumbersSchema,
  tenantSamplingNumbersSchema,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';
import type { SamplingNumbersApi } from './sampling-numbers-api';

const failureMessage = 'The sampling numbers could not be loaded.';

/** Browser client for the sampling numbers routes. The shell proxies `/v1` to the api. */
export function httpSamplingNumbersApi(fetchImpl: typeof fetch = fetch): SamplingNumbersApi {
  const http = createScreenHttp(fetchImpl);
  const pathOf = (path: string, standardCode: string) =>
    withPathId(path, '{standardCode}', standardCode);
  return {
    read: (standardCode) =>
      http.read(pathOf(samplingNumbersPaths.numbers, standardCode), {
        schema: standardSamplingNumbersSchema,
        failureMessage,
      }),
    save: (standardCode, command) =>
      http.command(
        pathOf(samplingNumbersPaths.numbers, standardCode),
        command,
        tenantSamplingNumbersSchema,
      ),
    clear: (standardCode, command) =>
      http.command(
        pathOf(samplingNumbersPaths.clear, standardCode),
        command,
        tenantSamplingNumbersSchema,
      ),
  };
}
