import { integrationSetupErrors, switchFlowSchema, type SwitchFlowInput } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, CommandDefinition, WriteStamp } from '@loomtiq/write';
import {
  findFlow,
  insertFlows,
  updateConnection,
  updateFlow,
  type ConnectionRow,
  type FlowRow,
} from '../infra/connection-repository';
import { flowAudit } from './connection-audit';
import {
  connectionCommand,
  installedAdapter,
  lockedConnection,
  type ConnectionPorts,
  type ConnectionResult,
} from './connections';
import { IntegrationRefusal } from './refusal';

type FlowKey = SwitchFlowInput['flowKey'];

function flowNotSupported(flowKey: FlowKey): IntegrationRefusal {
  return new IntegrationRefusal(integrationSetupErrors.flowNotSupported, [
    { field: 'flowKey', detail: flowKey },
  ]);
}

/** Holding a flow back never needs the adapter: it must also work when the adapter was removed. */
function assertCanSend(
  ports: ConnectionPorts,
  { adapterKey }: ConnectionRow,
  flowKey: FlowKey,
): void {
  if (!installedAdapter(ports, adapterKey).capabilities.flows.includes(flowKey)) {
    throw flowNotSupported(flowKey);
  }
}

/** Writes the flow, also one the adapter learned after the connection was made. Returns its audit row. */
async function writeFlow(
  tx: AppDatabase,
  connection: ConnectionRow,
  change: {
    readonly found: FlowRow | undefined;
    readonly next: Pick<FlowRow, 'flowKey' | 'state' | 'switchedOnAt'>;
    readonly stamp: WriteStamp;
  },
): Promise<AuditedRow> {
  const { found, next, stamp } = change;
  if (found) {
    await updateFlow(tx, found, { state: next.state, switchedOnAt: next.switchedOnAt, stamp });
    return flowAudit(found, { before: found, after: next });
  }
  const [inserted] = await insertFlows(tx, {
    ...next,
    connection,
    flowKeys: [next.flowKey],
    stamp,
  });
  if (!inserted) {
    throw new Error(`Flow ${next.flowKey} of connection ${connection.id} was not stored.`);
  }
  return flowAudit({ id: inserted.id, branchId: connection.branchId }, { after: next });
}

/**
 * Switches one flow on, paused or off. A flow that leaves off gets a new switch-on instant, because
 * it sends only what is posted from then on. A paused flow keeps its instant when it goes on again:
 * a new one would lose the events posted during the pause that intake has not read yet.
 */
export function switchFlowCommand(options: {
  readonly ports: ConnectionPorts;
}): CommandDefinition<SwitchFlowInput, ConnectionResult> {
  return {
    ...connectionCommand,
    name: 'switch_flow',
    schema: switchFlowSchema,
    commandId: (input) => input.commandId,
    handle: async ({ tx, input, stamp }) => {
      const { commandId, connectionId, flowKey, state } = input;
      const connection = await lockedConnection(tx, connectionId);
      const found = await findFlow(tx, { connectionId, flowKey });
      const leavesOff = state !== 'off' && (found?.state ?? 'off') === 'off';
      if (state === 'on' || leavesOff) {
        assertCanSend(options.ports, connection, flowKey);
      } else if (!found) {
        throw flowNotSupported(flowKey);
      }
      const switchedOnAt = leavesOff ? stamp.at : (found?.switchedOnAt ?? null);
      const auditedRow = await writeFlow(tx, connection, {
        found,
        next: { flowKey, state, switchedOnAt },
        stamp,
      });
      const version = await updateConnection(tx, connection, { values: {}, stamp });
      return { result: { commandId, connectionId, version }, auditedRows: [auditedRow] };
    },
  };
}
