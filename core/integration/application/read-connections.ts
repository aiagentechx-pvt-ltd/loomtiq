import {
  outboundRecordKinds,
  type adaptersSchema,
  type Connection,
  type connectionsSchema,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { z } from 'zod';
import { findConnection, findConnections, findFlows } from '../infra/connection-queries';
import type { ConnectionRow, FlowRow } from '../infra/connection-repository';
import { connectionNotFound } from './connections';
import type { IntegrationPorts } from './ports';

/** Who is reading: reads see the branches of the caller's scope. */
export interface IntegrationReadCaller {
  readonly db: AppDatabase;
  readonly auth: VerifiedAuthContext;
  readonly resolver: ScopeResolver;
  readonly ports: Pick<IntegrationPorts, 'adapters' | 'branchCodes'>;
}

const connectionIdSchema = z.uuid();

/** A connection the caller may see. An id that is no uuid names none. */
export async function connectionInScope(
  tx: AppDatabase,
  connectionId: string,
): Promise<ConnectionRow> {
  const isId = connectionIdSchema.safeParse(connectionId).success;
  const found = isId ? await findConnection(tx, connectionId) : undefined;
  if (!found) {
    throw connectionNotFound(connectionId);
  }
  return found;
}

/** The adapters this deployment installs, with the form of each. */
export function readAdapters({
  adapters,
}: Pick<IntegrationPorts, 'adapters'>): z.infer<typeof adaptersSchema> {
  return {
    rows: adapters.map(({ key, labelKey, capabilities, settingFields }) => ({
      adapterKey: key,
      labelKey,
      capabilities,
      settingFields: [...settingFields],
    })),
  };
}

/** In the contract's order, so that a screen always lists the flows the same way. */
function flowsInOrder(flows: readonly FlowRow[]): Connection['flows'] {
  return outboundRecordKinds.flatMap((kind) =>
    flows
      .filter(({ flowKey }) => flowKey === kind)
      .map(({ flowKey, state, switchedOnAt }) => ({
        flowKey,
        state,
        switchedOnAt: switchedOnAt?.toISOString() ?? null,
      })),
  );
}

function connectionOf(
  row: ConnectionRow,
  related: { readonly branchCode: string | undefined; readonly flows: readonly FlowRow[] },
): Connection {
  if (related.branchCode === undefined) {
    throw new Error(`Branch ${row.branchId} of connection ${row.id} has no code.`);
  }
  return {
    connectionId: row.id,
    version: row.version,
    name: row.name,
    adapterKey: row.adapterKey,
    branch: { id: row.branchId, code: related.branchCode },
    state: row.state,
    sandbox: row.sandbox,
    settings: row.settings,
    retryWaitsMinutes: row.retryWaitsMinutes,
    sendsInParallelMax: row.sendsInParallelMax,
    adapterTimeoutSeconds: row.adapterTimeoutSeconds,
    unitMappingsVersion: row.unitMappingsVersion,
    flows: flowsInOrder(related.flows),
  };
}

/** For the host's worker: the connections of the caller's branches. */
export function readConnectionIds(
  caller: Omit<IntegrationReadCaller, 'ports'>,
): Promise<readonly string[]> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) =>
    (await findConnections(tx)).map(({ id }) => id),
  );
}

/** The connections of the caller's branches, by name, each with its flows. */
export function readConnections(
  caller: IntegrationReadCaller,
): Promise<z.infer<typeof connectionsSchema>> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const connections = await findConnections(tx);
    const flows = await findFlows(
      tx,
      connections.map(({ id }) => id),
    );
    const branchCodes = await caller.ports.branchCodes(
      tx,
      connections.map(({ branchId }) => branchId),
    );
    return {
      rows: connections.map((row) =>
        connectionOf(row, {
          branchCode: branchCodes.get(row.branchId),
          flows: flows.filter(({ connectionId }) => connectionId === row.id),
        }),
      ),
    };
  });
}
