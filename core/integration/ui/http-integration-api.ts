import {
  adaptersSchema,
  connectionResultSchema,
  connectionsSchema,
  connectionTestSchema,
  healthSchema,
  integrationOperationsPaths,
  integrationSetupPaths,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import { withPathId } from '@loomtiq/write/envelope';
import type { IntegrationApi } from './integration-api';

const CONNECTION_ID = '{connectionId}';

/** Browser client for the integration routes. The shell proxies `/v1` to the api. */
export function httpIntegrationApi(fetchImpl: typeof fetch = fetch): IntegrationApi {
  const http = createScreenHttp(fetchImpl);
  return {
    health: () =>
      http.read(integrationOperationsPaths.health, {
        schema: healthSchema,
        failureMessage: 'The connections could not be loaded.',
      }),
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
    editConnection: (command) =>
      http.command(
        withPathId(integrationSetupPaths.connection, CONNECTION_ID, command.connectionId),
        command,
        connectionResultSchema,
      ),
    setConnectionState: (command) =>
      http.command(
        withPathId(integrationSetupPaths.connectionState, CONNECTION_ID, command.connectionId),
        command,
        connectionResultSchema,
      ),
    switchFlow: (command) =>
      http.command(
        withPathId(
          withPathId(integrationSetupPaths.flow, CONNECTION_ID, command.connectionId),
          '{flowKey}',
          command.flowKey,
        ),
        command,
        connectionResultSchema,
      ),
    testConnection: (connectionId) =>
      http.command(
        withPathId(integrationSetupPaths.test, CONNECTION_ID, connectionId),
        {},
        connectionTestSchema,
      ),
  };
}
