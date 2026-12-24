import type {
  Connection,
  ConnectionTest,
  CreateConnectionInput,
  EditConnectionInput,
  Health,
  SetConnectionStateInput,
  SaveUnitMappingsInput,
  SwitchFlowInput,
} from '@loomtiq/contracts';
import { integrationSetupErrors } from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import type {
  Adapters,
  Connections,
  IntegrationApi,
  IntegrationWriteResult,
} from './integration-api';
import {
  connectionSamples,
  connectionTestSample,
  healthSample,
  sampleAdapter,
  unitMappingsSample,
} from './integration-sample';
import { MemoryConnections } from './memory-connections';
import { MemoryUnitMappings } from './memory-unit-mappings';

export interface MemoryIntegrationApiOptions {
  /** Seed with the two sample connections. */
  withSampleConnections?: boolean;
}

/** In-memory integration API for the screens, their stories and their tests. */
export class MemoryIntegrationApi implements IntegrationApi {
  private readonly healthRows: Health['rows'];
  private readonly setup: MemoryConnections;
  private readonly mappings: MemoryUnitMappings;

  constructor(options: MemoryIntegrationApiOptions = {}) {
    this.healthRows = options.withSampleConnections ? healthSample.rows : [];
    this.setup = new MemoryConnections(options.withSampleConnections ? connectionSamples : []);
    this.mappings = new MemoryUnitMappings(
      this.setup,
      options.withSampleConnections ? [unitMappingsSample] : [],
    );
  }

  health(): Promise<Health> {
    return Promise.resolve({ rows: structuredClone(this.healthRows) });
  }

  adapters(): Promise<Adapters> {
    return Promise.resolve({ rows: [structuredClone(sampleAdapter)] });
  }

  connections(): Promise<Connections> {
    return Promise.resolve({ rows: this.setup.rows() });
  }

  createConnection(command: CreateConnectionInput) {
    return this.setup.create(command);
  }

  editConnection(command: EditConnectionInput) {
    return this.setup.edit(command);
  }

  setConnectionState(command: SetConnectionStateInput) {
    return this.setup.setState(command);
  }

  switchFlow(command: SwitchFlowInput) {
    return this.setup.switchFlow(command);
  }

  unitMappings(connectionId: Connection['connectionId']) {
    return this.mappings.read(connectionId);
  }

  saveUnitMappings(command: SaveUnitMappingsInput) {
    return this.mappings.save(command);
  }

  testConnection(
    connectionId: Connection['connectionId'],
  ): Promise<IntegrationWriteResult<ConnectionTest>> {
    const isKnown = this.setup.rows().some((saved) => saved.connectionId === connectionId);
    return Promise.resolve(
      isKnown
        ? { ok: true, result: structuredClone(connectionTestSample) }
        : writeRefusal(integrationSetupErrors.connectionNotFound, 'connectionId'),
    );
  }
}
