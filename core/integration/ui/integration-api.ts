import type { z } from 'zod';
import type {
  adaptersSchema,
  Connection,
  ConnectionTest,
  connectionResultSchema,
  connectionsSchema,
  CreateConnectionInput,
  Deliveries,
  DeliveriesQuery,
  DeliveryActionResult,
  DeliveryDetail,
  Runs,
  RunsQuery,
  EditConnectionInput,
  Health,
  IntegrationBacklog,
  IgnoreDelivery,
  MarkPostedManually,
  RetryDeliveries,
  SaveUnitMappingsInput,
  RunStockCheck,
  SetConnectionStateInput,
  StockCheck,
  StockSnapshotPreview,
  StockSnapshotResult,
  SwitchFlowInput,
  UnitMappings,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export type IntegrationWriteResult<Result> =
  { ok: true; result: Result } | { ok: false; failure: WriteFailureBody };

export type Adapters = z.infer<typeof adaptersSchema>;
export type Adapter = Adapters['rows'][number];
export type Connections = z.infer<typeof connectionsSchema>;
/** Every setup command answers with the connection and its new version. */
export type ConnectionResult = z.infer<typeof connectionResultSchema>;

/** One page of the error queue, of one connection or of all. */
export type DeliveriesRequest = Partial<Pick<DeliveriesQuery, 'connectionId' | 'pageToken'>>;

/** The external system's stock file, with the instant its stock was read. */
interface StockFileUpload {
  connectionId: string;
  takenAt: string;
  file: File;
}
export type ImportStockSnapshot = StockFileUpload & { commandId: string };
export type StockCheckRequest = RunStockCheck & { connectionId: string };

/** The connector screens talk to this port. The HTTP client and the sample store both fit. */
export interface IntegrationApi {
  /** Each connection the caller may see, with its counts and the health of every outward flow. */
  health(): Promise<Health>;
  /** How many documents of the active branch have not reached the external system. */
  backlog(): Promise<IntegrationBacklog>;
  /** The error queue: the documents that stopped or are held, oldest page first. */
  deliveries(request: DeliveriesRequest): Promise<Deliveries>;
  /** One document with its record and every try to send it. */
  delivery(deliveryId: string): Promise<DeliveryDetail>;
  /** What the sender and the stock checks did since an instant, newest first. */
  runs(query: RunsQuery): Promise<Runs>;
  /** Queues the documents again. When one of them is no longer open, none is queued. */
  retryDeliveries(command: RetryDeliveries): Promise<IntegrationWriteResult<DeliveryActionResult>>;
  /** Closes a document that will not be sent. */
  ignoreDelivery(command: IgnoreDelivery): Promise<IntegrationWriteResult<DeliveryActionResult>>;
  /** Closes a document that a person posted in the external system by hand. */
  markPostedManually(
    command: MarkPostedManually,
  ): Promise<IntegrationWriteResult<DeliveryActionResult>>;
  /** The last stock check of a connection, or null when none ran yet. */
  latestStockCheck(connectionId: string): Promise<StockCheck | null>;
  /** Reads a stock file and names its problems. It stores nothing. */
  previewStockSnapshot(
    upload: StockFileUpload,
  ): Promise<IntegrationWriteResult<StockSnapshotPreview>>;
  /** Stores a stock file whole, or not at all when a row has a problem. */
  importStockSnapshot(
    command: ImportStockSnapshot,
  ): Promise<IntegrationWriteResult<StockSnapshotResult>>;
  /** Compares the stock here with the newest stock file. */
  runStockCheck(command: StockCheckRequest): Promise<IntegrationWriteResult<StockCheck>>;
  /** The adapters installed on the server, each with its settings form. */
  adapters(): Promise<Adapters>;
  connections(): Promise<Connections>;
  createConnection(
    command: CreateConnectionInput,
  ): Promise<IntegrationWriteResult<ConnectionResult>>;
  editConnection(command: EditConnectionInput): Promise<IntegrationWriteResult<ConnectionResult>>;
  setConnectionState(
    command: SetConnectionStateInput,
  ): Promise<IntegrationWriteResult<ConnectionResult>>;
  switchFlow(command: SwitchFlowInput): Promise<IntegrationWriteResult<ConnectionResult>>;
  /** The unit mapping set in force. Version 0 with no rows when none was saved. */
  unitMappings(connectionId: Connection['connectionId']): Promise<UnitMappings>;
  /** Replaces the whole set with a new version. */
  saveUnitMappings(
    command: SaveUnitMappingsInput,
  ): Promise<IntegrationWriteResult<ConnectionResult>>;
  /** Tries the saved settings. It changes nothing and is not stored, so it carries no command id. */
  testConnection(
    connectionId: Connection['connectionId'],
  ): Promise<IntegrationWriteResult<ConnectionTest>>;
}
