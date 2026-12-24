import { integrationOperationLimits, runsQuerySchema, type Runs } from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { findRuns } from '../infra/delivery-queries';
import { parseQuery } from './parse-query';
import type { IntegrationReadCaller } from './read-connections';

/** The newest runs since an instant: sending passes and stock checks. */
export function readRuns(
  caller: Omit<IntegrationReadCaller, 'ports'>,
  query: unknown,
): Promise<Runs> {
  const { connectionId, since } = parseQuery(runsQuerySchema, query);
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const found = await findRuns(tx, {
      connectionId,
      since: new Date(since),
      limit: integrationOperationLimits.runsShownMax,
    });
    return {
      rows: found.map(({ run, connectionName }) => ({
        runId: run.id,
        connection: { id: run.connectionId, name: connectionName },
        kind: run.kind,
        startedAt: run.startedAt.toISOString(),
        finishedAt: run.finishedAt?.toISOString() ?? null,
        read: run.read,
        sent: run.sent,
        failed: run.failed,
        notRouted: run.notRouted,
      })),
    };
  });
}
