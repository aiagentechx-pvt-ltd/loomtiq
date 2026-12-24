import {
  adaptersSchema,
  connectionResultSchema,
  connectionsSchema,
  connectionTestSchema,
  healthSchema,
  integrationBacklogPaths,
  integrationBacklogSchema,
  integrationOperationsPaths,
  integrationSetupPaths,
  unitMappingsSchema,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';
import { deliveryRoutes } from './http-delivery-routes';
import { stockCheckRoutes } from './http-stock-check-routes';
import type { IntegrationApi } from './integration-api';

const CONNECTION_ID = '{connectionId}';

/** Browser client for the integration routes. The shell proxies `/v1` to the api. */
export function httpIntegrationApi(fetchImpl: typeof fetch = fetch): IntegrationApi {
  const http = createScreenHttp(fetchImpl);
  /** Posts a command on one connection. Each answers with the connection and its version. */
  const changeConnection = (path: string, command: { connectionId: string }) =>
    http.command(
      withPathId(path, CONNECTION_ID, command.connectionId),
      command,
      connectionResultSchema,
    );
  return {
    health: () =>
      http.read(integrationOperationsPaths.health, {
        schema: healthSchema,
        failureMessage: 'The connections could not be loaded.',
      }),
    backlog: () =>
      http.read(integrationBacklogPaths.backlog, {
        schema: integrationBacklogSchema,
        failureMessage:
          'The documents that have not reached the external system could not be counted.',
      }),
    ...deliveryRoutes(http),
    ...stockCheckRoutes(http, fetchImpl),
    adapters: () =>
      http.read(integrationSetupPaths.adapters, {
        schema: adaptersSchema,
        failureMessage: 'The adapters could not be loaded.',
      }),
    connections: () =>
      http.read(integrationSetupPaths.connections, {
        schema: connectionsSchema,
        failureMessage: 'The connections could not be loaded.',
      }),
    createConnection: (command) =>
      http.command(integrationSetupPaths.connections, command, connectionResultSchema),
    editConnection: (command) => changeConnection(integrationSetupPaths.connection, command),
    setConnectionState: (command) =>
      changeConnection(integrationSetupPaths.connectionState, command),
    switchFlow: (command) =>
      changeConnection(
        withPathId(integrationSetupPaths.flow, '{flowKey}', command.flowKey),
        command,
      ),
    unitMappings: (connectionId) =>
      http.read(withPathId(integrationSetupPaths.unitMappings, CONNECTION_ID, connectionId), {
        schema: unitMappingsSchema,
        failureMessage: 'The unit mappings could not be loaded.',
      }),
    saveUnitMappings: (command) => changeConnection(integrationSetupPaths.unitMappings, command),
    testConnection: (connectionId) =>
      http.command(
        withPathId(integrationSetupPaths.test, CONNECTION_ID, connectionId),
        {},
        connectionTestSchema,
      ),
  };
}
