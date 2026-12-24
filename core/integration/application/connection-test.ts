import {
  connectionTestSchema,
  integrationSetupErrors,
  type ConnectionTest,
} from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { findConnection } from '../infra/connection-queries';
import type { AdapterTarget, IntegrationAdapter } from './adapter-port';
import { installedAdapter } from './connections';
import type { IntegrationReadCaller } from './read-connections';
import { IntegrationRefusal } from './refusal';
import { withinTimeLimit } from './time-limit';

const MS_PER_SECOND = 1_000;
/** Below the 30 seconds after which the web client gives up, so the person still sees an answer. */
const CONNECTION_TEST_TIMEOUT_MS = 25_000;
/** The one step shown when the adapter gave no steps of its own. */
const UNFINISHED_STEP = 'connection_test';

/** The adapter's own steps. A test that throws or takes too long is one failed step. */
export async function testSteps(
  adapter: IntegrationAdapter,
  target: AdapterTarget,
  limitMs: number,
): Promise<ConnectionTest['steps']> {
  try {
    return await withinTimeLimit(limitMs, (signal) => adapter.test(target, signal));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [{ key: UNFINISHED_STEP, result: 'failed', message }];
  }
}

/** Tries a connection. It stores nothing, and calls the adapter after the read has ended. */
export async function testConnection(
  caller: IntegrationReadCaller,
  connectionId: string,
): Promise<ConnectionTest> {
  const found = await withScopedTransaction(caller.db, caller.auth, caller.resolver, (tx) =>
    findConnection(tx, connectionId),
  );
  if (!found) {
    throw new IntegrationRefusal(integrationSetupErrors.connectionNotFound, [
      { field: 'connectionId', detail: connectionId },
    ]);
  }
  const { tenantId, settings, sandbox, adapterTimeoutSeconds } = found;
  const steps = await testSteps(
    installedAdapter(caller.ports, found.adapterKey),
    { tenantId, connectionId, settings, sandbox },
    Math.min(CONNECTION_TEST_TIMEOUT_MS, adapterTimeoutSeconds * MS_PER_SECOND),
  );
  return connectionTestSchema.parse({ testedAt: new Date().toISOString(), steps });
}
