import { permissionKey, type PermissionCatalogue } from '@loomtiq/auth';
import {
  deliverySendSave,
  readConnectionIds,
  readConnectionsDueForStockCheck,
  runConnection,
  scheduledStockCheckCommand,
  stockCheckSave,
  type IntegrationHttpPorts,
} from '@loomtiq/integration';
import type { PurchasingPorts } from '@loomtiq/purchasing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import { goodsReceiptsFor } from '../modules/integration-ports';
import type { ConnectionJob } from './connection-pass';
import { systemPurpose } from './system-caller';

/** The audit actor ids of the two jobs. Never change them: audit rows name them. */
export const INTEGRATION_DISPATCH_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2108';
export const STOCK_CHECK_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2109';

/** Takes in each connection's new stock events, then sends what is due. */
export function integrationDispatch(
  catalogue: PermissionCatalogue,
  ports: { readonly integration: IntegrationHttpPorts; readonly purchasing: PurchasingPorts },
): ConnectionJob {
  return {
    purpose: systemPurpose(catalogue, {
      id: INTEGRATION_DISPATCH_ACTOR_ID,
      name: 'integration dispatch',
      keys: [permissionKey(deliverySendSave)],
    }),
    connectionIds: readConnectionIds,
    runConnection: (caller, pass) =>
      runConnection(
        caller,
        { ...ports.integration, goodsReceipts: goodsReceiptsFor(ports.purchasing, caller) },
        pass,
      ),
  };
}

const utcDayOf = (instant: Date): string => instant.toISOString().slice(0, 'YYYY-MM-DD'.length);

/** Checks the stock of each connection that has a stock file and no check of the last 24 hours. */
export function dailyStockCheck(
  catalogue: PermissionCatalogue,
  integration: IntegrationHttpPorts,
  now: () => Date = () => new Date(),
): ConnectionJob {
  return {
    purpose: systemPurpose(catalogue, {
      id: STOCK_CHECK_ACTOR_ID,
      name: 'stock check',
      keys: [permissionKey(stockCheckSave)],
    }),
    connectionIds: (caller) => readConnectionsDueForStockCheck(caller, now()),
    // One id for each day, so that two replicas that find the connection due store one check.
    runConnection: (caller, { connectionId }) =>
      executeCommand(caller, scheduledStockCheckCommand(integration), {
        commandId: deriveCommandId(connectionId, `stock check ${utcDayOf(now())}`),
        connectionId,
      }),
  };
}
