import type { z } from 'zod';
import type {
  adaptersSchema,
  Connection,
  ConnectionTest,
  connectionResultSchema,
  connectionsSchema,
  CreateConnectionInput,
  EditConnectionInput,
  Health,
  SaveUnitMappingsInput,
  SetConnectionStateInput,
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

/** The connector screens talk to this port. The HTTP client and the sample store both fit. */
export interface IntegrationApi {
  /** Each connection the caller may see, with its counts and the health of every outward flow. */
  health(): Promise<Health>;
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
