import {
  deliveriesSchema,
  deliveryActionResultSchema,
  deliveryDetailSchema,
  runsSchema,
  integrationOperationsPaths,
} from '@loomtiq/contracts';
import type { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';
import type { IntegrationApi } from './integration-api';

const DELIVERY_ID = '{deliveryId}';

function pathWith(path: string, query: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(name, value);
    }
  }
  return `${path}?${params}`;
}

/** The routes of the error queue and of the runs. */
export function deliveryRoutes(
  http: ReturnType<typeof createScreenHttp>,
): Pick<
  IntegrationApi,
  'deliveries' | 'delivery' | 'runs' | 'retryDeliveries' | 'ignoreDelivery' | 'markPostedManually'
> {
  const closeDelivery = (path: string, command: { deliveryId: string }) =>
    http.command(
      withPathId(path, DELIVERY_ID, command.deliveryId),
      command,
      deliveryActionResultSchema,
    );
  return {
    deliveries: (request) =>
      http.read(pathWith(integrationOperationsPaths.deliveries, request), {
        schema: deliveriesSchema,
        failureMessage: 'The error queue could not be loaded.',
      }),
    delivery: (deliveryId) =>
      http.read(withPathId(integrationOperationsPaths.delivery, DELIVERY_ID, deliveryId), {
        schema: deliveryDetailSchema,
        failureMessage: 'The document could not be loaded.',
      }),
    runs: (query) =>
      http.read(pathWith(integrationOperationsPaths.runs, query), {
        schema: runsSchema,
        failureMessage: 'The runs could not be loaded.',
      }),
    retryDeliveries: (command) =>
      http.command(integrationOperationsPaths.retry, command, deliveryActionResultSchema),
    ignoreDelivery: (command) => closeDelivery(integrationOperationsPaths.ignore, command),
    markPostedManually: (command) =>
      closeDelivery(integrationOperationsPaths.postedManually, command),
  };
}
