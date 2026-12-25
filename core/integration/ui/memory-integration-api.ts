import type {
  Connection,
  ConnectionTest,
  CreateConnectionInput,
  EditConnectionInput,
  Health,
  IgnoreDelivery,
  IntegrationBacklog,
  MarkPostedManually,
  RetryDeliveries,
  Runs,
  RunsQuery,
  SetConnectionStateInput,
  SaveUnitMappingsInput,
  SwitchFlowInput,
} from '@loomtiq/contracts';
import { integrationSetupErrors } from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import { deliverySamples } from './delivery-sample';
import type {
  Adapters,
  Connections,
  DeliveriesRequest,
  ImportStockSnapshot,
  IntegrationApi,
  IntegrationWriteResult,
  StockCheckRequest,
} from './integration-api';
import {
  connectionSamples,
  connectionTestSample,
  healthSample,
  sampleAdapter,
  unitMappingsSample,
} from './integration-sample';
import { MemoryDeliveries } from './memory-deliveries';
import { MemoryConnections } from './memory-connections';
import { MemoryStockChecks } from './memory-stock-checks';
import { MemoryUnitMappings } from './memory-unit-mappings';
import { runSamples } from './run-sample';
import { stockCheckSample } from './stock-check-sample';

export interface MemoryIntegrationApiOptions {
  /** Seed with the two sample connections. */
  withSampleConnections?: boolean;
}

/** In-memory integration API for the screens, their stories and their tests. */
export class MemoryIntegrationApi implements IntegrationApi {
  private readonly healthRows: Health['rows'];
  private readonly setup: MemoryConnections;
  private readonly mappings: MemoryUnitMappings;
  private readonly withSamples: boolean;
  private readonly deliveryStore: MemoryDeliveries;
  private readonly stockChecks: MemoryStockChecks;

  constructor(options: MemoryIntegrationApiOptions = {}) {
    this.withSamples = options.withSampleConnections ?? false;
    this.healthRows = options.withSampleConnections ? healthSample.rows : [];
    this.setup = new MemoryConnections(options.withSampleConnections ? connectionSamples : []);
    this.deliveryStore = new MemoryDeliveries(options.withSampleConnections ? deliverySamples : []);
    this.stockChecks = new MemoryStockChecks(
      options.withSampleConnections ? [stockCheckSample] : [],
    );
    this.mappings = new MemoryUnitMappings(
      this.setup,
      options.withSampleConnections ? [unitMappingsSample] : [],
    );
  }

  health(): Promise<Health> {
    return Promise.resolve({
      rows: this.deliveryStore.withOpenErrorCounts(structuredClone(this.healthRows)),
    });
  }

  backlog(): Promise<IntegrationBacklog> {
    return Promise.resolve(this.deliveryStore.backlog());
  }

  deliveries(request: DeliveriesRequest) {
    return this.deliveryStore.queue(request);
  }

  delivery(deliveryId: string) {
    return this.deliveryStore.find(deliveryId);
  }

  runs({ connectionId, since }: RunsQuery): Promise<Runs> {
    const rows = this.withSamples ? runSamples(new Date()) : [];
    return Promise.resolve({
      rows: rows.filter(
        ({ connection, startedAt }) =>
          startedAt >= since && (connectionId === undefined || connection.id === connectionId),
      ),
    });
  }

  retryDeliveries(command: RetryDeliveries) {
    return this.deliveryStore.retry(command);
  }

  ignoreDelivery(command: IgnoreDelivery) {
    return this.deliveryStore.ignore(command);
  }

  markPostedManually(command: MarkPostedManually) {
    return this.deliveryStore.markPosted(command);
  }

  latestStockCheck(connectionId: string) {
    return this.stockChecks.latest(connectionId);
  }

  previewStockSnapshot() {
    return this.stockChecks.preview();
  }

  importStockSnapshot(command: ImportStockSnapshot) {
    return this.stockChecks.importFile(command);
  }

  runStockCheck(command: StockCheckRequest) {
    return this.stockChecks.run(command);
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
