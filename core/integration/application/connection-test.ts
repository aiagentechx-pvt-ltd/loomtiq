import { connectionTestSchema, type ConnectionTest } from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import type { AdapterTarget, IntegrationAdapter } from './adapter-port';
import { installedAdapter } from './connections';
import { connectionInScope, type IntegrationReadCaller } from './read-connections';
import { MS_PER_SECOND, withinTimeLimit } from './time-limit';

/** Below the 30 seconds after which the web client gives up, so the person still sees an answer. */
const CONNECTION_TEST_TIMEOUT_MS = 25_000;
/** The one step shown when the adapter gave no steps of its own. */
const UNFINISHED_STEP = 'connection_test';

const stepsSchema = connectionTestSchema.shape.steps;

/** How long a test waits for the adapter: the connection's own limit, when that is shorter. */
export function testLimitMs(adapterTimeoutSeconds: number): number {
  return Math.min(CONNECTION_TEST_TIMEOUT_MS, adapterTimeoutSeconds * MS_PER_SECOND);
}

/** The adapter's own steps. A test that throws, takes too long or answers no steps is one failed step. */
export async function testSteps(
  adapter: IntegrationAdapter,
  target: AdapterTarget,
  limitMs: number,
): Promise<ConnectionTest['steps']> {
  try {
    const answer = await withinTimeLimit(limitMs, (signal) => adapter.test(target, signal));
    const steps = stepsSchema.safeParse(answer);
    if (!steps.success) {
      throw new Error(`Adapter ${adapter.key} gave no valid steps.`);
    }
    return steps.data;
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
    connectionInScope(tx, connectionId),
  );
  const { tenantId, settings, sandbox, adapterTimeoutSeconds } = found;
  const steps = await testSteps(
    installedAdapter(caller.ports, found.adapterKey),
    { tenantId, connectionId, settings, sandbox },
    testLimitMs(adapterTimeoutSeconds),
  );
  return { testedAt: new Date().toISOString(), steps };
}
