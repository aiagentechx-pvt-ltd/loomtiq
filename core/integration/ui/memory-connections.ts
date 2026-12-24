import {
  integrationSetupErrors,
  type Connection,
  type CreateConnectionInput,
  type EditConnectionInput,
  type SetConnectionStateInput,
  type SwitchFlowInput,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import type { ConnectionResult, IntegrationWriteResult } from './integration-api';
import { integrationSampleIds, sampleFlows } from './integration-sample';
import { MemoryReceipts } from './memory-receipts';

/** The sample adapter's own rule for its folder: a relative path in small letters. */
const RELATIVE_FOLDER = /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/;

type SetupAnswer = Promise<IntegrationWriteResult<ConnectionResult>>;

interface ChangeCommand {
  commandId: string;
  connectionId: string;
  /** Absent on a flow switch, which the server takes whatever the version. */
  version?: number;
}

/** What the server says of a folder that does not fit; null when it does. */
function folderRefusal(connection: Connection) {
  return RELATIVE_FOLDER.test(connection.settings['folder'] ?? '')
    ? null
    : writeRefusal(integrationSetupErrors.settingsInvalid, 'settings.folder');
}

/** The connections of the sample store, with the server's rules for the setup commands. */
export class MemoryConnections {
  private readonly byId: Map<string, Connection>;
  private readonly receipts = new MemoryReceipts<ConnectionResult>();

  constructor(connections: readonly Connection[]) {
    this.byId = new Map(connections.map((connection) => [connection.connectionId, connection]));
  }

  rows(): Connection[] {
    return structuredClone([...this.byId.values()]);
  }

  /** The sample store is one branch, so it takes one connection. */
  create(command: CreateConnectionInput): SetupAnswer {
    return this.receipts.answer(command, () => {
      if (this.byId.size > 0) {
        return writeRefusal(integrationSetupErrors.branchHasConnection);
      }
      const { commandId, ...setup } = command;
      return this.save(commandId, {
        ...setup,
        connectionId: integrationSampleIds.newConnection,
        version: 1,
        branch: { id: integrationSampleIds.firstBranch, code: 'B-01' },
        state: 'active',
        unitMappingsVersion: 0,
        flows: sampleFlows({}),
      });
    });
  }

  edit(command: EditConnectionInput): SetupAnswer {
    const { commandId: _commandId, version: _version, ...setup } = command;
    return this.change(command, (saved) => ({ ...saved, ...setup }));
  }

  setState(command: SetConnectionStateInput): SetupAnswer {
    return this.change(command, (saved) => ({ ...saved, state: command.state }));
  }

  switchFlow(command: SwitchFlowInput): SetupAnswer {
    const switchedOnAt = new Date().toISOString();
    return this.change(command, (saved) => ({
      ...saved,
      flows: saved.flows.map((flow) =>
        flow.flowKey === command.flowKey
          ? {
              ...flow,
              state: command.state,
              switchedOnAt: command.state === 'on' ? switchedOnAt : flow.switchedOnAt,
            }
          : flow,
      ),
    }));
  }

  find(connectionId: string): Connection | undefined {
    return this.byId.get(connectionId);
  }

  /** A saved mapping set changes its connection: returns the connection's new version. */
  setUnitMappingsVersion(connection: Connection, unitMappingsVersion: number): number {
    const version = connection.version + 1;
    this.byId.set(connection.connectionId, { ...connection, version, unitMappingsVersion });
    return version;
  }

  private change(command: ChangeCommand, apply: (saved: Connection) => Connection): SetupAnswer {
    return this.receipts.answer(command, () => {
      const saved = this.byId.get(command.connectionId);
      if (saved === undefined) {
        return writeRefusal(integrationSetupErrors.connectionNotFound, 'connectionId');
      }
      if (command.version !== undefined && command.version !== saved.version) {
        return writeRefusal(integrationSetupErrors.connectionChanged, 'version');
      }
      return this.save(command.commandId, { ...apply(saved), version: saved.version + 1 });
    });
  }

  private save(
    commandId: string,
    connection: Connection,
  ): IntegrationWriteResult<ConnectionResult> {
    const { connectionId, version } = connection;
    const refusal = folderRefusal(connection);
    if (refusal !== null) {
      return refusal;
    }
    this.byId.set(connectionId, connection);
    return { ok: true, result: { commandId, connectionId, version } };
  }
}
