import {
  integrationSetupErrors,
  type SaveUnitMappingsInput,
  type UnitMappings,
} from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import type { ConnectionResult, IntegrationWriteResult } from './integration-api';
import { integrationSampleIds } from './integration-sample';
import type { MemoryConnections } from './memory-connections';
import { MemoryReceipts } from './memory-receipts';

/** The unit mapping set of each connection of the sample store, with the server's version rule. */
export class MemoryUnitMappings {
  private readonly byConnection: Map<string, UnitMappings>;
  private readonly receipts = new MemoryReceipts<ConnectionResult>();

  constructor(
    private readonly connections: MemoryConnections,
    sets: readonly UnitMappings[],
  ) {
    this.byConnection = new Map(sets.map((set) => [set.connectionId, set]));
  }

  read(connectionId: string): Promise<UnitMappings> {
    const noneSaved = { connectionId, version: 0, savedBy: null, savedAt: null, rows: [] };
    return Promise.resolve(structuredClone(this.byConnection.get(connectionId) ?? noneSaved));
  }

  save(command: SaveUnitMappingsInput): Promise<IntegrationWriteResult<ConnectionResult>> {
    return this.receipts.answer(command, () => {
      const { commandId, connectionId, basedOnVersion, rows } = command;
      const connection = this.connections.find(connectionId);
      if (connection === undefined) {
        return writeRefusal(integrationSetupErrors.connectionNotFound, 'connectionId');
      }
      if (basedOnVersion !== connection.unitMappingsVersion) {
        return writeRefusal(integrationSetupErrors.unitMappingsChanged, 'basedOnVersion');
      }
      const version = basedOnVersion + 1;
      this.byConnection.set(connectionId, {
        connectionId,
        version,
        savedBy: { id: integrationSampleIds.person, name: 'Sample person' },
        savedAt: new Date().toISOString(),
        rows: structuredClone(rows),
      });
      const connectionVersion = this.connections.mappingsSaved(connection, version);
      return { ok: true, result: { commandId, connectionId, version: connectionVersion } };
    });
  }
}
