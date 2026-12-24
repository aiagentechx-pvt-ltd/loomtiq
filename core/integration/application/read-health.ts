import { outboundRecordKinds, type Health } from '@loomtiq/contracts';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { DAY_MS } from '../domain/day';
import { flowHealth } from '../domain/flow-health';
import { findConnections } from '../infra/connection-queries';
import type { ConnectionRow } from '../infra/connection-repository';
import {
  countOpenErrors,
  findFlowsWithSent,
  type FlowWithSent,
  type OpenErrors,
} from '../infra/health-queries';
import type { IntegrationReadCaller } from './read-connections';

type ConnectionHealth = Health['rows'][number];

/** What the rows of a health read are made of, for every connection of the caller. */
interface HealthFacts {
  readonly flows: readonly FlowWithSent[];
  readonly openErrors: readonly OpenErrors[];
  readonly branchCodes: ReadonlyMap<string, string>;
}

/** The flows of a connection, in the contract's order. */
function flowsOf(
  { id, state: connectionState }: ConnectionRow,
  { flows, openErrors }: HealthFacts,
): ConnectionHealth['flows'] {
  return outboundRecordKinds.flatMap((kind) => {
    const isOfFlow = (row: Pick<OpenErrors, 'connectionId' | 'flowKey'>) =>
      row.connectionId === id && row.flowKey === kind;
    const errorCount = openErrors.find(isOfFlow)?.deliveries ?? 0;
    return flows.filter(isOfFlow).map(({ state, lastSentAt, sentCount }) => ({
      flowKey: kind,
      health: flowHealth({
        state,
        isConnectionPaused: connectionState === 'paused',
        openErrors: errorCount,
      }),
      sentLast24h: sentCount ?? 0,
      openErrors: errorCount,
      lastSentAt: lastSentAt?.toISOString() ?? null,
    }));
  });
}

const total = (counts: readonly number[]) => counts.reduce((sum, added) => sum + added, 0);

function healthOf(connection: ConnectionRow, facts: HealthFacts): ConnectionHealth {
  const code = facts.branchCodes.get(connection.branchId);
  if (code === undefined) {
    throw new Error(`Branch ${connection.branchId} of connection ${connection.id} has no code.`);
  }
  const flows = flowsOf(connection, facts);
  // Instants in UTC sort as text.
  const sentInstants = flows
    .map(({ lastSentAt }) => lastSentAt)
    .filter((at) => at !== null)
    .sort();
  return {
    connection: { id: connection.id, name: connection.name },
    adapterKey: connection.adapterKey,
    branch: { id: connection.branchId, code },
    paused: connection.state === 'paused',
    sentLast24h: total(flows.map(({ sentLast24h }) => sentLast24h)),
    openErrors: total(flows.map(({ openErrors }) => openErrors)),
    lastSentAt: sentInstants.at(-1) ?? null,
    flows,
  };
}

/** How each connection of the caller's branches is doing, by name, with every flow it has. */
export function readHealth(caller: IntegrationReadCaller, now: Date): Promise<Health> {
  return withScopedTransaction(caller.db, caller.auth, caller.resolver, async (tx) => {
    const connections = await findConnections(tx);
    const facts = {
      flows: await findFlowsWithSent(tx, new Date(now.getTime() - DAY_MS)),
      openErrors: await countOpenErrors(tx),
      branchCodes: await caller.ports.branchCodes(
        tx,
        connections.map(({ branchId }) => branchId),
      ),
    };
    return { rows: connections.map((connection) => healthOf(connection, facts)) };
  });
}
