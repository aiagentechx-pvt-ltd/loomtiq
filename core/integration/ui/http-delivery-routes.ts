import {
  deliveriesSchema,
  deliveryActionResultSchema,
  integrationOperationsPaths,
} from '@loomtiq/contracts';
import type { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';
import type { DeliveriesRequest, IntegrationApi } from './integration-api';

const DELIVERY_ID = '{deliveryId}';

function queuePath({ connectionId, pageToken }: DeliveriesRequest): string {
  const query = new URLSearchParams();
  if (connectionId !== undefined) {
    query.set('connectionId', connectionId);
  }
  if (pageToken !== undefined) {
    query.set('pageToken', pageToken);
  }
  return `${integrationOperationsPaths.deliveries}?${query}`;
}

/** The routes of the error queue. */
export function deliveryRoutes(
  http: ReturnType<typeof createScreenHttp>,
): Pick<
  IntegrationApi,
  'deliveries' | 'retryDeliveries' | 'ignoreDelivery' | 'markPostedManually'
> {
  const closeDelivery = (path: string, command: { deliveryId: string }) =>
    http.command(
      withPathId(path, DELIVERY_ID, command.deliveryId),
      command,
      deliveryActionResultSchema,
    );
  return {
    deliveries: (request) =>
      http.read(queuePath(request), {
        schema: deliveriesSchema,
        failureMessage: 'The error queue could not be loaded.',
      }),
    retryDeliveries: (command) =>
      http.command(integrationOperationsPaths.retry, command, deliveryActionResultSchema),
    ignoreDelivery: (command) => closeDelivery(integrationOperationsPaths.ignore, command),
    markPostedManually: (command) =>
      closeDelivery(integrationOperationsPaths.postedManually, command),
  };
}
