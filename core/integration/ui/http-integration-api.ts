import { healthSchema, integrationOperationsPaths } from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import type { IntegrationApi } from './integration-api';

/** Browser client for the integration routes. The shell proxies `/v1` to the api. */
export function httpIntegrationApi(fetchImpl: typeof fetch = fetch): IntegrationApi {
  const http = createScreenHttp(fetchImpl);
  return {
    health: () =>
      http.read(integrationOperationsPaths.health, {
        schema: healthSchema,
        failureMessage: 'The connections could not be loaded.',
      }),
  };
}
